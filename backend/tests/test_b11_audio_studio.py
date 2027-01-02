"""B11 verification tests for Real Audio & Podcast Subtitle Studio engine.

Covers 3 mandatory QA hardening rounds against real PostgreSQL + real RIFF WAV synthesis:
- Round 1 (Core Signal & Domain Verification):
  * GET /api/v1/audio/ambient-presets: 200 both unauthenticated and authenticated,
    exact 4 presets (gamma_focus, alpha_reading, pink_rain, night_library),
    44100Hz / 2ch / 16bit metadata
  * GET /api/v1/audio/ambient-wav: all 4 presets parsed with stdlib `wave.open`,
    verifying channels==2, sampwidth==2, framerate==44100, nframes==seconds*44100,
    non-silent body RMS, stereo L!=R difference, fade-in/fade-out edge attenuation,
    zero clipping/overflow, and Goertzel DFT binaural frequency accuracy
    (200Hz L / 240Hz R for gamma_focus, 180Hz L / 190Hz R for alpha_reading)
  * POST /api/v1/audio/podcast-export: standard SRT timecodes & monotonic cues,
    LRC tags ([ti:...], [by:...], [MM:SS.xx]), structured timeline, Jianying/PPT
    multitrackScript (per-speaker tracks, slideCues, scriptMarkdown), auto-estimated
    duration when durationSec is omitted, and ttsExtension runtime toggle
    (local_script_only vs openai_compatible_ready with zero API key leak!)
- Round 2 (Edge, Isolation & Auth/CSRF Hardening):
  * Illegal query/body params rejected with 422 INVALID_REQUEST
  * Auth 401 AUTH_REQUIRED & CSRF 403 CSRF_TOKEN_INVALID
  * Cross-user goalId isolation -> 404 RESOURCE_NOT_FOUND
- Round 3 (Strict camelCase Wire Contract):
  * Recursive `_assert_strict_camel_case` on every JSON response payload including
    speaker names with underscores & uppercase letters (e.g. "Host_Alpha", "Guest_Beta")
"""

from __future__ import annotations

import array
import io
import json
import math
import os
import re
import sys
import wave
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.entities import ModelSetting
from app.services.model_settings import SETTINGS_ROW_ID, encrypt_api_key
from tests.api._support import (
    CSRF_HEADER,
    cleanup_accounts,
    create_goal,
    error_code,
    headers,
    register,
)

SAMPLE_RATE_HZ = 44100
ALL_PRESET_IDS: tuple[str, ...] = (
    "gamma_focus",
    "alpha_reading",
    "pink_rain",
    "night_library",
)

SRT_RANGE_RE = re.compile(
    r"^(\d{2}):(\d{2}):(\d{2}),(\d{3}) --> (\d{2}):(\d{2}):(\d{2}),(\d{3})$"
)
LRC_CUE_RE = re.compile(r"^\[(\d{2}):(\d{2})\.(\d{2})\](.+)$")

_EXTRA_CLEANUP_TABLES: tuple[str, ...] = (
    "personal_skills",
    "review_cards",
    "pending_telemetry_records",
    "wechat_bindings",
    "user_memory_items",
    "patrol_alerts",
)


def _assert_strict_camel_case(value: Any, path: str = "$") -> None:
    """Recursively verify that every JSON object key is strictly camelCase."""

    if isinstance(value, dict):
        for key, item in value.items():
            assert isinstance(key, str), f"Non-string key at {path}: {key!r}"
            assert "_" not in key, f"snake_case key leak at {path}.{key}"
            assert key and not key[0].isupper(), f"PascalCase key leak at {path}.{key}"
            _assert_strict_camel_case(item, f"{path}.{key}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_strict_camel_case(item, f"{path}[{idx}]")


def _database_url_from_dotenv() -> str | None:
    """Read DATABASE_URL from the repository .env file when env var is unset."""

    env_path = Path(__file__).resolve().parents[2] / ".env"
    if not env_path.is_file():
        return None
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        if key.strip() == "DATABASE_URL":
            cleaned = val.strip().strip('"').strip("'")
            if cleaned.startswith("postgresql+psycopg://"):
                return cleaned
    return None


def _build_b11_settings(**overrides: Any) -> Settings:
    """Resolve reachable PostgreSQL settings without silently skipping tests."""

    settings = Settings.from_env()
    candidates = [settings.database_url]
    if not os.environ.get("DATABASE_URL"):
        dotenv_url = _database_url_from_dotenv()
        if dotenv_url and dotenv_url not in candidates:
            candidates.insert(0, dotenv_url)

    last_error: Exception | None = None
    for url in candidates:
        engine = create_engine(url, connect_args={"connect_timeout": 2})
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            update_payload = {"database_url": url, **overrides}
            return settings.model_copy(update=update_payload)
        except Exception as exc:  # pragma: no cover - diagnostic fallback
            last_error = exc
        finally:
            engine.dispose()

    raise RuntimeError(
        "PostgreSQL database is required for B11 tests but was unreachable. "
        f"Tried {len(candidates)} URL(s); last error: {last_error}"
    )


def _cleanup_b11_rows(app: Any, emails: list[str]) -> None:
    if not emails:
        return
    with session_scope(app.state.session_factory) as session:
        for email in emails:
            ids = [
                row[0]
                for row in session.execute(
                    text("SELECT id FROM users WHERE lower(email) = :email"),
                    {"email": email.lower()},
                ).all()
            ]
            if not ids:
                continue
            for table in _EXTRA_CLEANUP_TABLES:
                session.execute(
                    text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"),
                    {"ids": ids},
                )
        session.commit()
    cleanup_accounts(app, emails)


@contextmanager
def _preserve_model_settings_row(session_factory: Any) -> Iterator[None]:
    """Snapshot and restore the global model_settings row so tests never pollute shared DB."""

    snapshot: dict[str, Any] | None = None
    with session_scope(session_factory) as session:
        row = session.get(ModelSetting, SETTINGS_ROW_ID)
        if row is not None:
            snapshot = {
                "provider": row.provider,
                "base_url": row.base_url,
                "model_name": row.model_name,
                "api_key_ciphertext": row.api_key_ciphertext,
                "api_key_last4": row.api_key_last4,
                "timeout_seconds": row.timeout_seconds,
                "updated_at": row.updated_at,
                "updated_by_user_id": row.updated_by_user_id,
            }
    try:
        yield
    finally:
        with session_scope(session_factory) as session:
            existing = session.get(ModelSetting, SETTINGS_ROW_ID)
            if snapshot is None:
                if existing is not None:
                    session.delete(existing)
            else:
                if existing is None:
                    existing = ModelSetting(id=SETTINGS_ROW_ID)
                    session.add(existing)
                for field_name, field_val in snapshot.items():
                    setattr(existing, field_name, field_val)
            session.commit()


@pytest.fixture()
def b11_client() -> Iterator[tuple[TestClient, list[str]]]:
    app = create_app(_build_b11_settings())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            _cleanup_b11_rows(app, emails)


def _decode_stereo_pcm16(wav_bytes: bytes) -> tuple[wave._wave_params, array.array, array.array]:
    """Parse WAV bytes with stdlib `wave` and return `(params, left_samples, right_samples)`."""

    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        params = wf.getparams()
        raw_frames = wf.readframes(params.nframes)

    samples = array.array("h")
    samples.frombytes(raw_frames)
    if sys.byteorder != "little":
        samples.byteswap()

    assert len(samples) == params.nframes * params.nchannels
    left = samples[0::2]
    right = samples[1::2]
    return params, left, right


def _rms(samples: Sequence[int]) -> float:
    assert len(samples) > 0
    mean_sq = sum(s * s for s in samples) / len(samples)
    return math.sqrt(mean_sq)


def _goertzel_magnitude(samples: Sequence[int], sample_rate: int, target_hz: float) -> float:
    """Single-bin DFT magnitude via Goertzel algorithm (100% Python stdlib)."""

    n = len(samples)
    omega = 2.0 * math.pi * target_hz / sample_rate
    coeff = 2.0 * math.cos(omega)
    s_prev = 0.0
    s_prev2 = 0.0
    for x in samples:
        s = x + coeff * s_prev - s_prev2
        s_prev2 = s_prev
        s_prev = s
    power = s_prev2 * s_prev2 + s_prev * s_prev - coeff * s_prev * s_prev2
    return math.sqrt(max(power, 0.0)) / n


def _srt_to_ms(hours: str, minutes: str, seconds: str, millis: str) -> int:
    return ((int(hours) * 60 + int(minutes)) * 60 + int(seconds)) * 1000 + int(millis)


# ---------------------------------------------------------------------------
# Round 1: Ambient Presets Catalog (Public & Authenticated)
# ---------------------------------------------------------------------------


def test_audio_ambient_presets_public_and_authenticated(
    b11_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b11_client

    # Public unauthenticated access must return 200
    pub_resp = client.get("/api/v1/audio/ambient-presets")
    assert pub_resp.status_code == 200, pub_resp.text
    pub_data = pub_resp.json()
    _assert_strict_camel_case(pub_data)

    assert pub_data["sampleRateHz"] == SAMPLE_RATE_HZ
    assert pub_data["channels"] == 2
    assert pub_data["bitDepth"] == 16
    assert pub_data["minSeconds"] == 5
    assert pub_data["maxSeconds"] == 30
    assert pub_data["defaultSeconds"] == 15

    presets = pub_data["presets"]
    assert isinstance(presets, list) and len(presets) == 4
    assert [p["id"] for p in presets] == list(ALL_PRESET_IDS)

    expected_meta: dict[str, tuple[str, float | None, float | None]] = {
        "gamma_focus": ("binaural", 40.0, 200.0),
        "alpha_reading": ("binaural", 10.0, 180.0),
        "pink_rain": ("ambient_noise", None, None),
        "night_library": ("ambient_noise", None, None),
    }
    for preset in presets:
        assert set(preset.keys()) == {
            "id",
            "name",
            "shortLabel",
            "mode",
            "beatHz",
            "carrierHz",
            "description",
            "recommendedScene",
            "defaultSeconds",
        }
        exp_mode, exp_beat, exp_carrier = expected_meta[preset["id"]]
        assert preset["mode"] == exp_mode
        assert preset["beatHz"] == exp_beat
        assert preset["carrierHz"] == exp_carrier
        assert isinstance(preset["name"], str) and preset["name"].strip()
        assert isinstance(preset["shortLabel"], str) and preset["shortLabel"].strip()
        assert isinstance(preset["description"], str) and preset["description"].strip()
        assert isinstance(preset["recommendedScene"], str) and preset["recommendedScene"].strip()
        assert 5 <= preset["defaultSeconds"] <= 30

    # Authenticated access must also return 200 with identical catalog
    register(client, emails, prefix="b11-presets")
    auth_resp = client.get("/api/v1/audio/ambient-presets", headers=headers(client))
    assert auth_resp.status_code == 200, auth_resp.text
    auth_data = auth_resp.json()
    _assert_strict_camel_case(auth_data)
    assert auth_data == pub_data


# ---------------------------------------------------------------------------
# Round 1: Real WAV Synthesis (All 4 Presets, Stereo, RMS, Fade, Zero Overflow)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("preset_id", ALL_PRESET_IDS)
def test_audio_ambient_wav_all_4_presets_signal_quality(
    b11_client: tuple[TestClient, list[str]],
    preset_id: str,
) -> None:
    client, emails = b11_client
    register(client, emails, prefix=f"b11-wav-{preset_id[:5]}")
    seconds = 5

    resp = client.get(
        f"/api/v1/audio/ambient-wav?preset={preset_id}&seconds={seconds}",
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("content-type", "").startswith("audio/wav")
    assert ".wav" in resp.headers.get("content-disposition", "")
    assert resp.headers.get("x-audio-preset") == preset_id
    assert resp.headers.get("x-audio-duration-seconds") == str(seconds)
    assert resp.headers.get("x-audio-sample-rate") == str(SAMPLE_RATE_HZ)

    # Verify genuine RIFF/WAVE header & stdlib wave decoding
    assert resp.content[:4] == b"RIFF"
    assert resp.content[8:12] == b"WAVE"
    params, left, right = _decode_stereo_pcm16(resp.content)

    assert params.nchannels == 2
    assert params.sampwidth == 2
    assert params.framerate == SAMPLE_RATE_HZ
    assert params.nframes == seconds * SAMPLE_RATE_HZ
    assert params.comptype == "NONE"

    # Zero clipping / overflow (all 16-bit signed values strictly within [-32767, 32767])
    peak_left = max(abs(s) for s in left)
    peak_right = max(abs(s) for s in right)
    assert 0 < peak_left <= 32767
    assert 0 < peak_right <= 32767

    # Mid-body (1.5s .. 3.5s) must be clearly non-silent
    mid_start = int(1.5 * SAMPLE_RATE_HZ)
    mid_end = int(3.5 * SAMPLE_RATE_HZ)
    body_left_rms = _rms(left[mid_start:mid_end])
    body_right_rms = _rms(right[mid_start:mid_end])
    assert body_left_rms > 200.0, f"{preset_id} left body RMS too low: {body_left_rms}"
    assert body_right_rms > 200.0, f"{preset_id} right body RMS too low: {body_right_rms}"

    # True stereo L != R separation
    diff_rms = math.sqrt(
        sum((left[i] - right[i]) ** 2 for i in range(mid_start, mid_end))
        / (mid_end - mid_start)
    )
    assert diff_rms > 100.0, f"{preset_id} stereo L-R difference too small: {diff_rms}"

    # Fade-in (first 0.05s) and fade-out (last 0.05s) RMS must be significantly attenuated
    edge_len = int(0.05 * SAMPLE_RATE_HZ)
    fade_in_rms = _rms(left[:edge_len])
    fade_out_rms = _rms(left[-edge_len:])
    assert fade_in_rms < body_left_rms * 0.25, (
        f"{preset_id} fade-in RMS ({fade_in_rms:.1f}) not attenuated vs body ({body_left_rms:.1f})"
    )
    assert fade_out_rms < body_left_rms * 0.25, (
        f"{preset_id} fade-out RMS ({fade_out_rms:.1f}) not attenuated vs body ({body_left_rms:.1f})"
    )
    assert abs(left[0]) < 500 and abs(right[0]) < 500
    assert abs(left[-1]) < 500 and abs(right[-1]) < 500

    # Determinism & LRU cache immutability check: repeating the same request must
    # return byte-for-byte identical WAV output (never corrupt cached base tile).
    resp_repeat = client.get(
        f"/api/v1/audio/ambient-wav?preset={preset_id}&seconds={seconds}",
        headers=headers(client),
    )
    assert resp_repeat.status_code == 200
    assert resp_repeat.content == resp.content


def test_audio_ambient_wav_default_and_max_duration_bounds(
    b11_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-bounds")

    # Omitted query params -> defaults to gamma_focus, 15s
    default_resp = client.get("/api/v1/audio/ambient-wav", headers=headers(client))
    assert default_resp.status_code == 200, default_resp.text
    assert default_resp.headers.get("x-audio-preset") == "gamma_focus"
    assert default_resp.headers.get("x-audio-duration-seconds") == "15"
    params_15, left_15, right_15 = _decode_stereo_pcm16(default_resp.content)
    assert params_15.nframes == 15 * SAMPLE_RATE_HZ
    assert max(abs(s) for s in left_15) <= 32767
    assert max(abs(s) for s in right_15) <= 32767

    # Maximum allowed duration -> 30s pink_rain (10x noise tile seam)
    max_resp = client.get(
        "/api/v1/audio/ambient-wav?preset=pink_rain&seconds=30",
        headers=headers(client),
    )
    assert max_resp.status_code == 200, max_resp.text
    assert max_resp.headers.get("x-audio-duration-seconds") == "30"
    params_30, left_30, right_30 = _decode_stereo_pcm16(max_resp.content)
    assert params_30.nframes == 30 * SAMPLE_RATE_HZ
    assert _rms(left_30[SAMPLE_RATE_HZ * 10 : SAMPLE_RATE_HZ * 12]) > 200.0
    assert _rms(right_30[SAMPLE_RATE_HZ * 10 : SAMPLE_RATE_HZ * 12]) > 200.0
    assert max(abs(s) for s in left_30) <= 32767
    assert max(abs(s) for s in right_30) <= 32767


# ---------------------------------------------------------------------------
# Round 1: Binaural Beat Frequency Accuracy via Goertzel DFT
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("preset_id", "expected_left_hz", "expected_right_hz", "scan_freqs"),
    [
        (
            "gamma_focus",
            200,
            240,
            (160, 170, 180, 190, 200, 210, 220, 230, 240, 250, 260, 280),
        ),
        (
            "alpha_reading",
            180,
            190,
            (150, 160, 170, 180, 190, 200, 210, 220, 230),
        ),
    ],
)
def test_audio_binaural_beat_frequency_accuracy(
    b11_client: tuple[TestClient, list[str]],
    preset_id: str,
    expected_left_hz: int,
    expected_right_hz: int,
    scan_freqs: tuple[int, ...],
) -> None:
    client, emails = b11_client
    register(client, emails, prefix=f"b11-fft-{preset_id[:5]}")

    resp = client.get(
        f"/api/v1/audio/ambient-wav?preset={preset_id}&seconds=5",
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    _, left, right = _decode_stereo_pcm16(resp.content)

    # Take an exact 1-second steady-state slice [2.0s .. 3.0s] outside fade envelopes
    start_idx = 2 * SAMPLE_RATE_HZ
    end_idx = 3 * SAMPLE_RATE_HZ
    left_slice = left[start_idx:end_idx]
    right_slice = right[start_idx:end_idx]

    left_spectrum = {
        hz: _goertzel_magnitude(left_slice, SAMPLE_RATE_HZ, float(hz))
        for hz in scan_freqs
    }
    right_spectrum = {
        hz: _goertzel_magnitude(right_slice, SAMPLE_RATE_HZ, float(hz))
        for hz in scan_freqs
    }

    peak_left_hz = max(left_spectrum, key=lambda hz: left_spectrum[hz])
    peak_right_hz = max(right_spectrum, key=lambda hz: right_spectrum[hz])

    assert peak_left_hz == expected_left_hz, (
        f"{preset_id} left peak={peak_left_hz}Hz (expected {expected_left_hz}Hz), "
        f"spectrum={left_spectrum}"
    )
    assert peak_right_hz == expected_right_hz, (
        f"{preset_id} right peak={peak_right_hz}Hz (expected {expected_right_hz}Hz), "
        f"spectrum={right_spectrum}"
    )
    assert peak_right_hz - peak_left_hz == expected_right_hz - expected_left_hz

    # Cross-channel isolation: Left's carrier dominates Right's carrier frequency and vice versa
    assert left_spectrum[expected_left_hz] > left_spectrum[expected_right_hz] * 5.0
    assert right_spectrum[expected_right_hz] > right_spectrum[expected_left_hz] * 5.0


# ---------------------------------------------------------------------------
# Round 1 & Round 3: Podcast Export (SRT, LRC, Timeline, Multitrack, Strict camelCase)
# ---------------------------------------------------------------------------


def test_audio_podcast_export_srt_lrc_timeline_multitrack_and_camel_case(
    b11_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-podcast")

    # Deliberately include underscores & uppercase letters in speakerName to prove
    # speaker names are NEVER leaked as JSON object keys!
    request_body = {
        "title": "GoalRoute 周刊播客：专注力与双耳节拍",
        "gapSec": 0.4,
        "lines": [
            {
                "speakerName": "Host_Alpha",
                "text": "欢迎收听本期播客，今天我们来复盘高专注任务拆解方法。",
                "durationSec": 4.5,
            },
            {
                "speakerName": "Guest_Beta",
                "text": "核心原则是把大目标拆成 45 到 60 分钟的闭环行动。",
                "durationSec": 5.0,
            },
            {
                "speakerName": "Host_Alpha",
                "text": "再配合 40Hz Gamma 专注声景与每日闪卡复盘，效率提升非常明显。",
                "durationSec": 5.5,
            },
        ],
    }
    resp = client.post(
        "/api/v1/audio/podcast-export",
        json=request_body,
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    _assert_strict_camel_case(payload)

    assert payload["title"] == request_body["title"]
    assert payload["lineCount"] == 3
    assert payload["speakerCount"] == 2
    assert payload["speakers"] == ["Host_Alpha", "Guest_Beta"]
    # Expected total: 4.5 + 0.4 + 5.0 + 0.4 + 5.5 = 15.8s
    assert float(payload["totalDurationSec"]) == pytest.approx(15.8, abs=0.05)

    # 1. Strict SRT verification
    srt_text: str = payload["srt"]
    srt_blocks = [block.strip() for block in srt_text.strip().split("\n\n") if block.strip()]
    assert len(srt_blocks) == 3
    prev_end_ms = -1
    for expected_idx, block in enumerate(srt_blocks, start=1):
        lines = block.splitlines()
        assert len(lines) >= 3, f"Malformed SRT block: {block!r}"
        assert lines[0].strip() == str(expected_idx)
        match = SRT_RANGE_RE.match(lines[1].strip())
        assert match is not None, f"Invalid SRT timestamp line: {lines[1]!r}"
        start_ms = _srt_to_ms(*match.groups()[:4])
        end_ms = _srt_to_ms(*match.groups()[4:])
        assert start_ms < end_ms, f"SRT cue {expected_idx} start >= end: {lines[1]}"
        assert start_ms >= prev_end_ms, f"SRT cue {expected_idx} overlaps previous cue"
        prev_end_ms = end_ms
        cue_body = "\n".join(lines[2:])
        assert request_body["lines"][expected_idx - 1]["text"] in cue_body

    # 2. Strict LRC verification
    lrc_text: str = payload["lrc"]
    lrc_lines = [line.strip() for line in lrc_text.splitlines() if line.strip()]
    assert any(line == f"[ti:{request_body['title']}]" for line in lrc_lines)
    assert any(line.startswith("[by:") and line.endswith("]") for line in lrc_lines)
    lrc_cues = [m for line in lrc_lines if (m := LRC_CUE_RE.match(line)) is not None]
    assert len(lrc_cues) == 3
    prev_cs = -1
    for idx, match in enumerate(lrc_cues):
        mins, secs, cs, body = match.groups()
        total_cs = (int(mins) * 60 + int(secs)) * 100 + int(cs)
        assert total_cs >= prev_cs
        prev_cs = total_cs
        assert request_body["lines"][idx]["speakerName"] in body
        assert request_body["lines"][idx]["text"] in body

    # 3. Structured timeline verification
    timeline = payload["timeline"]
    assert len(timeline) == 3
    for idx, entry in enumerate(timeline, start=1):
        assert set(entry.keys()) == {
            "index",
            "speakerName",
            "trackId",
            "text",
            "startSec",
            "endSec",
            "durationSec",
            "srtStart",
            "srtEnd",
            "lrcTag",
        }
        assert entry["index"] == idx
        assert entry["startSec"] < entry["endSec"]
        assert (entry["endSec"] - entry["startSec"]) == pytest.approx(
            entry["durationSec"], abs=0.02
        )
    assert timeline[-1]["endSec"] == pytest.approx(payload["totalDurationSec"], abs=0.05)

    # 4. Jianying / PPT multitrackScript verification
    mt = payload["multitrackScript"]
    assert set(mt.keys()) == {
        "formatVersion",
        "compatibleTools",
        "totalDurationSec",
        "tracks",
        "slideCues",
        "scriptMarkdown",
    }
    assert isinstance(mt["formatVersion"], str) and mt["formatVersion"]
    assert isinstance(mt["compatibleTools"], list) and len(mt["compatibleTools"]) >= 1
    assert len(mt["tracks"]) == 2
    tracks_by_speaker = {t["speakerName"]: t for t in mt["tracks"]}
    assert set(tracks_by_speaker.keys()) == {"Host_Alpha", "Guest_Beta"}
    assert tracks_by_speaker["Host_Alpha"]["segmentCount"] == 2
    assert tracks_by_speaker["Guest_Beta"]["segmentCount"] == 1
    for track in mt["tracks"]:
        assert set(track.keys()) == {
            "trackId",
            "speakerName",
            "segmentCount",
            "totalSpeakingSec",
            "voiceHint",
            "segments",
        }
        assert track["totalSpeakingSec"] > 0
        assert len(track["segments"]) == track["segmentCount"]
        for seg in track["segments"]:
            assert set(seg.keys()) == {
                "cueIndex",
                "startSec",
                "endSec",
                "durationSec",
                "srtRange",
                "text",
            }
            assert seg["startSec"] < seg["endSec"]

    slide_cues = mt["slideCues"]
    assert isinstance(slide_cues, list) and len(slide_cues) >= 1
    for cue in slide_cues:
        assert set(cue.keys()) == {
            "cueIndex",
            "timestamp",
            "speakerName",
            "headline",
            "speakerNotes",
        }
    assert isinstance(mt["scriptMarkdown"], str) and request_body["title"] in mt["scriptMarkdown"]
    assert "Host_Alpha" in mt["scriptMarkdown"] and "Guest_Beta" in mt["scriptMarkdown"]


# ---------------------------------------------------------------------------
# Round 1: Auto-Estimated Duration When durationSec Is Omitted
# ---------------------------------------------------------------------------


def test_audio_podcast_export_auto_estimated_duration(
    b11_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-autodur")

    resp = client.post(
        "/api/v1/audio/podcast-export",
        json={
            "title": "自动估时校验",
            "lines": [
                {"speakerName": "Narrator", "text": "大家好。"},
                {
                    "speakerName": "Narrator",
                    "text": (
                        "这是一段更长的深度讲解内容，用来验证当调用方没有显式传入 "
                        "durationSec 参数时，音频工坊会根据字符数量与语速自动估算更合理的时长。"
                    ),
                },
            ],
        },
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    _assert_strict_camel_case(payload)

    tl = payload["timeline"]
    assert len(tl) == 2
    assert tl[0]["durationSec"] > 0
    assert tl[1]["durationSec"] > tl[0]["durationSec"]
    assert tl[1]["startSec"] >= tl[0]["endSec"]
    assert payload["totalDurationSec"] == pytest.approx(tl[-1]["endSec"], abs=0.05)


# ---------------------------------------------------------------------------
# Round 1: ttsExtension Runtime Toggle (local_script_only vs openai_compatible_ready)
# ---------------------------------------------------------------------------


def test_audio_podcast_export_tts_extension_toggle_and_zero_secret_leak() -> None:
    secret_key = "sk-test-secret-never-leak-778899"
    fake_base_url = "https://tts-offline-probe.invalid/v1"

    base_settings = _build_b11_settings(
        model_provider="mock",
        model_base_url="",
        model_name="",
        model_api_key="",
    )
    app_mock = create_app(base_settings)
    emails: list[str] = []

    sample_body = {
        "title": "TTS 扩展切换测试",
        "lines": [
            {"speakerName": "Host_One", "text": "检测语音合成接口配置状态。", "durationSec": 3.0},
            {"speakerName": "Guest_Two", "text": "确保密钥绝对不会泄露。", "durationSec": 3.0},
        ],
    }

    with _preserve_model_settings_row(app_mock.state.session_factory):
        try:
            # 1) Clear DB override row so mock/unconfigured settings take effect
            with session_scope(app_mock.state.session_factory) as session:
                existing = session.get(ModelSetting, SETTINGS_ROW_ID)
                if existing is not None:
                    session.delete(existing)
                    session.commit()

            with TestClient(app_mock) as client_mock:
                register(client_mock, emails, prefix="b11-tts-mock")
                resp_mock = client_mock.post(
                    "/api/v1/audio/podcast-export",
                    json=sample_body,
                    headers=headers(client_mock),
                )
                assert resp_mock.status_code == 200, resp_mock.text
                data_mock = resp_mock.json()
                _assert_strict_camel_case(data_mock)

                tts_mock = data_mock["ttsExtension"]
                assert set(tts_mock.keys()) == {
                    "available",
                    "mode",
                    "provider",
                    "modelName",
                    "audioSpeechEndpoint",
                    "recommendedVoices",
                    "note",
                }
                assert tts_mock["available"] is False
                assert tts_mock["mode"] == "local_script_only"
                assert tts_mock["audioSpeechEndpoint"] is None
                assert len(tts_mock["recommendedVoices"]) == 2
                for voice in tts_mock["recommendedVoices"]:
                    assert set(voice.keys()) == {"speakerName", "suggestedVoice"}
                    assert voice["suggestedVoice"]
                assert isinstance(tts_mock["note"], str) and tts_mock["note"].strip()

                # 2) Configure OpenAI-compatible runtime model_settings row with encrypted key
                with session_scope(app_mock.state.session_factory) as session:
                    session.add(
                        ModelSetting(
                            id=SETTINGS_ROW_ID,
                            provider="openai",
                            base_url=fake_base_url,
                            model_name="gpt-4o-mini-tts",
                            api_key_ciphertext=encrypt_api_key(base_settings, secret_key),
                            api_key_last4=secret_key[-4:],
                            timeout_seconds=15,
                        )
                    )
                    session.commit()

                resp_ready = client_mock.post(
                    "/api/v1/audio/podcast-export",
                    json=sample_body,
                    headers=headers(client_mock),
                )
                assert resp_ready.status_code == 200, resp_ready.text
                data_ready = resp_ready.json()
                _assert_strict_camel_case(data_ready)

                tts_ready = data_ready["ttsExtension"]
                assert tts_ready["available"] is True
                assert tts_ready["mode"] == "openai_compatible_ready"
                assert tts_ready["provider"] == "openai"
                assert tts_ready["audioSpeechEndpoint"] == f"{fake_base_url}/audio/speech"
                assert len(tts_ready["recommendedVoices"]) == 2

                # Hard secrecy invariant: API key must NEVER appear anywhere in response
                serialized = json.dumps(data_ready, ensure_ascii=False)
                assert secret_key not in resp_ready.text
                assert secret_key not in serialized
                assert "778899" not in resp_ready.text
        finally:
            _cleanup_b11_rows(app_mock, emails)


# ---------------------------------------------------------------------------
# Round 2: Illegal Parameters Rejected With 422
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "query",
    [
        "preset=gamma_focus&seconds=9999",
        "preset=gamma_focus&seconds=0",
        "preset=gamma_focus&seconds=4",
        "preset=gamma_focus&seconds=31",
        "preset=invalid_sound&seconds=10",
    ],
)
def test_audio_ambient_wav_illegal_params_422(
    b11_client: tuple[TestClient, list[str]],
    query: str,
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-badwav")

    resp = client.get(f"/api/v1/audio/ambient-wav?{query}", headers=headers(client))
    assert resp.status_code == 422, resp.text
    assert error_code(resp) == "INVALID_REQUEST"
    _assert_strict_camel_case(resp.json())


@pytest.mark.parametrize(
    "bad_body",
    [
        {"title": "Empty Lines", "lines": []},
        {
            "title": "Negative Duration",
            "lines": [{"speakerName": "Host", "text": "hi", "durationSec": -1}],
        },
        {
            "title": "Zero Duration",
            "lines": [{"speakerName": "Host", "text": "hi", "durationSec": 0}],
        },
        {
            "title": "   ",
            "lines": [{"speakerName": "Host", "text": "hi"}],
        },
        {
            "title": "Blank Speaker",
            "lines": [{"speakerName": "   ", "text": "hi"}],
        },
        {
            "title": "Blank Text",
            "lines": [{"speakerName": "Host", "text": "   "}],
        },
        {
            "title": "Extra Top Field",
            "unknownField": True,
            "lines": [{"speakerName": "Host", "text": "hi"}],
        },
        {
            "title": "Extra Line Field",
            "lines": [{"speakerName": "Host", "text": "hi", "extraNested": 123}],
        },
        {
            "title": "NaN Duration String",
            "lines": [{"speakerName": "Host", "text": "hi", "durationSec": "NaN"}],
        },
        {
            "title": "Infinity Duration String",
            "lines": [{"speakerName": "Host", "text": "hi", "durationSec": "Infinity"}],
        },
        {
            "title": "NaN Gap String",
            "gapSec": "NaN",
            "lines": [{"speakerName": "Host", "text": "hi"}],
        },
        {
            "title": "Infinity Gap String",
            "gapSec": "Infinity",
            "lines": [{"speakerName": "Host", "text": "hi"}],
        },
        {
            "title": "Excessive Duration",
            "lines": [{"speakerName": "Host", "text": "hi", "durationSec": 601}],
        },
        {
            "title": "Negative Gap",
            "gapSec": -0.5,
            "lines": [{"speakerName": "Host", "text": "hi"}],
        },
        {
            "title": "Excessive Gap",
            "gapSec": 5.5,
            "lines": [{"speakerName": "Host", "text": "hi"}],
        },
    ],
)
def test_audio_podcast_export_illegal_payloads_422(
    b11_client: tuple[TestClient, list[str]],
    bad_body: dict[str, Any],
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-badpod")

    resp = client.post(
        "/api/v1/audio/podcast-export",
        json=bad_body,
        headers=headers(client),
    )
    assert resp.status_code == 422, resp.text
    assert error_code(resp) == "INVALID_REQUEST"
    _assert_strict_camel_case(resp.json())


@pytest.mark.parametrize(
    "raw_json",
    [
        b'{"title":"Raw NaN","lines":[{"speakerName":"Host","text":"hi","durationSec":NaN}]}',
        b'{"title":"Raw Inf","lines":[{"speakerName":"Host","text":"hi","durationSec":Infinity}]}',
        b'{"title":"Raw NegInf","gapSec":-Infinity,"lines":[{"speakerName":"Host","text":"hi"}]}',
    ],
)
def test_audio_podcast_export_raw_non_finite_json_rejected(
    b11_client: tuple[TestClient, list[str]],
    raw_json: bytes,
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-nan")

    resp = client.post(
        "/api/v1/audio/podcast-export",
        content=raw_json,
        headers={**headers(client), "Content-Type": "application/json"},
    )
    assert resp.status_code in (400, 422), resp.text
    assert error_code(resp) in ("MALFORMED_REQUEST", "INVALID_REQUEST")
    _assert_strict_camel_case(resp.json())


def test_audio_podcast_export_multiline_blank_lines_and_bracket_title(
    b11_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = b11_client
    register(client, emails, prefix="b11-edge")

    resp = client.post(
        "/api/v1/audio/podcast-export",
        json={
            "title": "复盘特辑 [第 13 期]",
            "lines": [
                {
                    "speakerName": "Host_Edge_Case",
                    "text": "第一段内容\n\n第二段内容（含空行）",
                    "durationSec": 3.0,
                }
            ],
        },
        headers=headers(client),
    )
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    _assert_strict_camel_case(payload)

    # Embedded blank lines must be collapsed so SRT retains exact 1 block
    srt_blocks = [b.strip() for b in payload["srt"].strip().split("\n\n") if b.strip()]
    assert len(srt_blocks) == 1
    assert "第一段内容" in srt_blocks[0] and "第二段内容" in srt_blocks[0]
    # Bracket inside title must not produce malformed LRC [ti:...] tag
    first_lrc_line = payload["lrc"].splitlines()[0]
    assert first_lrc_line.startswith("[ti:") and first_lrc_line.endswith("]")
    assert first_lrc_line.count("]") == 1


# ---------------------------------------------------------------------------
# Round 2: Auth (401), CSRF (403), and Cross-User goalId Isolation (404)
# ---------------------------------------------------------------------------


def test_audio_auth_csrf_and_cross_user_goal_isolation(
    b11_client: tuple[TestClient, list[str]],
) -> None:
    client_a, emails = b11_client
    valid_body = {
        "title": "权限校验播客",
        "lines": [{"speakerName": "Host", "text": "测试权限与隔离。", "durationSec": 2.5}],
    }

    # Unauthenticated protected routes -> 401 AUTH_REQUIRED
    unauth_wav = client_a.get("/api/v1/audio/ambient-wav?preset=gamma_focus&seconds=5")
    assert unauth_wav.status_code == 401
    assert error_code(unauth_wav) == "AUTH_REQUIRED"
    _assert_strict_camel_case(unauth_wav.json())

    unauth_export = client_a.post("/api/v1/audio/podcast-export", json=valid_body)
    assert unauth_export.status_code == 401
    assert error_code(unauth_export) == "AUTH_REQUIRED"
    _assert_strict_camel_case(unauth_export.json())

    # Authenticated POST without CSRF or invalid CSRF -> 403 CSRF_TOKEN_INVALID
    register(client_a, emails, prefix="b11-user-a")
    no_csrf = client_a.post("/api/v1/audio/podcast-export", json=valid_body)
    assert no_csrf.status_code == 403, no_csrf.text
    assert error_code(no_csrf) == "CSRF_TOKEN_INVALID"
    _assert_strict_camel_case(no_csrf.json())

    bad_csrf = client_a.post(
        "/api/v1/audio/podcast-export",
        json=valid_body,
        headers={CSRF_HEADER: "invalid-csrf-token"},
    )
    assert bad_csrf.status_code == 403, bad_csrf.text
    assert error_code(bad_csrf) == "CSRF_TOKEN_INVALID"

    # Cross-user goalId ownership check
    goal_a = create_goal(client_a, title="用户 A 播客归属目标")["goalId"]

    owned_resp = client_a.post(
        "/api/v1/audio/podcast-export",
        json={**valid_body, "goalId": goal_a},
        headers=headers(client_a),
    )
    assert owned_resp.status_code == 200, owned_resp.text
    _assert_strict_camel_case(owned_resp.json())

    with TestClient(client_a.app) as client_b:
        register(client_b, emails, prefix="b11-user-b")

        cross_resp = client_b.post(
            "/api/v1/audio/podcast-export",
            json={**valid_body, "goalId": goal_a},
            headers=headers(client_b),
        )
        assert cross_resp.status_code == 404, cross_resp.text
        assert error_code(cross_resp) == "RESOURCE_NOT_FOUND"
        _assert_strict_camel_case(cross_resp.json())

        missing_resp = client_b.post(
            "/api/v1/audio/podcast-export",
            json={**valid_body, "goalId": "nonexistent-goal-id-404"},
            headers=headers(client_b),
        )
        assert missing_resp.status_code == 404, missing_resp.text
        assert error_code(missing_resp) == "RESOURCE_NOT_FOUND"
