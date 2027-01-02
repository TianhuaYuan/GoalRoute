"""Real PCM ambient audio synthesis and podcast subtitle/script studio engine.

Pure Python 3.12 standard-library DSP (``wave``, ``math``, ``array``, ``io``,
``random``) with zero external audio packages and zero network egress:
- 4 scientific ambient presets (40Hz Gamma binaural, 10Hz Alpha binaural,
  decorrelated stereo Paul Kellet pink rain noise, decorrelated stereo
  Brownian warm library room noise) rendered as true 16-bit 44.1kHz stereo
  RIFF WAVE PCM with smooth 0.8s raised-cosine fade-in/fade-out edges.
- Structured podcast export producing standard SubRip ``.srt``, ``.lrc``,
  per-cue timeline, Jianying / PowerPoint multitrack production script, and
  runtime OpenAI-compatible TTS capability metadata without exposing secrets.
"""

from __future__ import annotations

import array
import io
import math
import random
import re
import sys
import wave
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Literal

from app.core.errors import ApiError
from app.services.model_settings import ModelConfig

AmbientPresetId = Literal["gamma_focus", "alpha_reading", "pink_rain", "night_library"]
AmbientPresetMode = Literal["binaural", "ambient_noise"]

SAMPLE_RATE_HZ = 44100
CHANNELS = 2
BIT_DEPTH = 16
SAMPLE_WIDTH_BYTES = 2
MIN_DURATION_SECONDS = 5
MAX_DURATION_SECONDS = 30
DEFAULT_DURATION_SECONDS = 15
FADE_SECONDS = 0.8
MAX_PCM16 = 32767

_BINAURAL_TILE_SECONDS = 1
_NOISE_TILE_SECONDS = 3
_NOISE_XFADE_SECONDS = 0.3
_NOISE_WARMUP_FRAMES = 256

_MULTITRACK_FORMAT_VERSION = "goalroute-multitrack-v1"
_COMPATIBLE_TOOLS: tuple[str, ...] = (
    "剪映 (CapCut / Jianying) 多轨配音",
    "PowerPoint / Keynote 演讲者备注",
    "Adobe Premiere / Audacity SRT 字幕",
)

# OpenAI-compatible TTS voices with concise Chinese production hints.
_VOICE_POOL: tuple[tuple[str, str], ...] = (
    ("alloy", "alloy — 清晰均衡主持音色"),
    ("nova", "nova — 明亮亲和讲解音色"),
    ("echo", "echo — 沉稳理性分析音色"),
    ("onyx", "onyx — 厚重叙事总结音色"),
    ("shimmer", "shimmer — 轻盈温润过渡音色"),
    ("fable", "fable — 富有表现力故事音色"),
)

_CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_LATIN_WORD_RE = re.compile(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*")
_PAUSE_PUNCT_RE = re.compile(r"[，。！？；：、,.!?;:]")
_WHITESPACE_RE = re.compile(r"\s+")
_HEADLINE_SPLIT_RE = re.compile(r"[。！？!?；;\n]+")


@dataclass(frozen=True)
class AmbientPresetSpec:
    """Immutable metadata for a scientific ambient focus sound preset."""

    id: AmbientPresetId
    name: str
    short_label: str
    mode: AmbientPresetMode
    beat_hz: float | None
    carrier_hz: float | None
    description: str
    recommended_scene: str
    default_seconds: int = DEFAULT_DURATION_SECONDS

    def to_dto(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "shortLabel": self.short_label,
            "mode": self.mode,
            "beatHz": self.beat_hz,
            "carrierHz": self.carrier_hz,
            "description": self.description,
            "recommendedScene": self.recommended_scene,
            "defaultSeconds": self.default_seconds,
        }


AMBIENT_PRESETS: tuple[AmbientPresetSpec, ...] = (
    AmbientPresetSpec(
        id="gamma_focus",
        name="40Hz Gamma 深度专注双耳节拍",
        short_label="Gamma 40Hz",
        mode="binaural",
        beat_hz=40.0,
        carrier_hz=200.0,
        description=(
            "左耳 200Hz / 右耳 240Hz 纯正弦双耳差频（40Hz Gamma 波），"
            "叠加温润低频五度泛音底垫，用于高强度编码、难题攻关与心流冲刺。"
        ),
        recommended_scene="深度编程 / 复杂推导 / 论文冲刺",
    ),
    AmbientPresetSpec(
        id="alpha_reading",
        name="10Hz Alpha 舒缓阅读",
        short_label="Alpha 10Hz",
        mode="binaural",
        beat_hz=10.0,
        carrier_hz=180.0,
        description=(
            "左耳 180Hz / 右耳 190Hz 双耳差频（10Hz Alpha 波），"
            "搭配柔和泛音底垫，平缓认知紧张并保持持续阅读理解节奏。"
        ),
        recommended_scene="精读文献 / 闪卡复习 / 复盘整理",
    ),
    AmbientPresetSpec(
        id="pink_rain",
        name="温润粉红雨噪",
        short_label="粉红雨噪",
        mode="ambient_noise",
        beat_hz=None,
        carrier_hz=None,
        description=(
            "双声道去相关 Paul Kellet 1/f 粉红噪声经细雨暖色滤波与无缝循环交叉淡化，"
            "柔和掩蔽突发环境杂音，适合长时间沉浸工作。"
        ),
        recommended_scene="常规任务推进 / 开放空间隔音 / 午后专注",
    ),
    AmbientPresetSpec(
        id="night_library",
        name="深夜图书馆暖噪",
        short_label="深夜图书馆",
        mode="ambient_noise",
        beat_hz=None,
        carrier_hz=None,
        description=(
            "双声道去相关布朗低频暖室噪（1/f²）辅以极轻柔木质共鸣底音，"
            "还原安静舒缓的深夜自习室声场。"
        ),
        recommended_scene="晚间写作 / 睡前复盘 / 轻度反思",
    ),
)

PRESET_IDS: tuple[AmbientPresetId, ...] = tuple(spec.id for spec in AMBIENT_PRESETS)
_PRESET_MAP: dict[str, AmbientPresetSpec] = {spec.id: spec for spec in AMBIENT_PRESETS}


@dataclass(frozen=True)
class PodcastLineInput:
    """Normalized podcast script line passed into the export builder."""

    speaker_name: str
    text: str
    duration_sec: float | None = None


def list_ambient_presets() -> dict[str, Any]:
    """Return strict camelCase metadata for all 4 ambient presets and WAV specs."""

    return {
        "sampleRateHz": SAMPLE_RATE_HZ,
        "channels": CHANNELS,
        "bitDepth": BIT_DEPTH,
        "minSeconds": MIN_DURATION_SECONDS,
        "maxSeconds": MAX_DURATION_SECONDS,
        "defaultSeconds": DEFAULT_DURATION_SECONDS,
        "presets": [spec.to_dto() for spec in AMBIENT_PRESETS],
    }


def _clamp_pcm16(sample: float) -> int:
    scaled = int(round(sample * MAX_PCM16))
    if scaled > MAX_PCM16:
        return MAX_PCM16
    if scaled < -MAX_PCM16:
        return -MAX_PCM16
    return scaled


def _build_binaural_tile(
    *,
    left_hz: float,
    right_hz: float,
    pad_root_hz: float,
    pad_fifth_hz: float,
) -> array.array[int]:
    """Generate a 1-second exact-period stereo PCM16 tile for binaural presets.

    All frequencies are integer Hz so ``SAMPLE_RATE_HZ`` frames complete exact
    integer cycles, guaranteeing zero phase click across loop boundaries.
    """

    frames = SAMPLE_RATE_HZ * _BINAURAL_TILE_SECONDS
    inv_sr = 1.0 / SAMPLE_RATE_HZ
    two_pi = 2.0 * math.pi
    sin = math.sin

    w_left = two_pi * left_hz * inv_sr
    w_right = two_pi * right_hz * inv_sr
    w_root = two_pi * pad_root_hz * inv_sr
    w_fifth = two_pi * pad_fifth_hz * inv_sr
    w_left_oct = two_pi * (left_hz * 2.0) * inv_sr
    w_right_oct = two_pi * (right_hz * 2.0) * inv_sr

    # Primary carriers dominate spectral energy (0.42 vs 0.06/0.03/0.025 pad),
    # yielding unmistakable Goertzel/FFT peaks at exact L/R carrier frequencies
    # while remaining warm to listen to and staying well below clipping (peak ~0.535).
    amp_carrier = 0.42
    amp_root = 0.06
    amp_fifth = 0.03
    amp_oct = 0.025

    tile = array.array("h", [0]) * (frames * CHANNELS)
    idx = 0
    for i in range(frames):
        pad = amp_root * sin(w_root * i) + amp_fifth * sin(w_fifth * i)
        left_val = amp_carrier * sin(w_left * i) + pad + amp_oct * sin(w_left_oct * i)
        right_val = amp_carrier * sin(w_right * i) + pad + amp_oct * sin(w_right_oct * i)
        tile[idx] = _clamp_pcm16(left_val)
        tile[idx + 1] = _clamp_pcm16(right_val)
        idx += 2
    return tile


def _generate_pink_channel(total_samples: int, seed: int) -> list[float]:
    """Generate Paul Kellet 7-stage 1/f pink noise with rain-warmth smoothing."""

    rng = random.Random(seed)
    rand = rng.random
    b0 = b1 = b2 = b3 = b4 = b5 = b6 = 0.0
    lp = 0.0

    # Warm up filter state so initial samples match steady-state spectral density.
    for _ in range(_NOISE_WARMUP_FRAMES):
        white = rand() * 2.0 - 1.0
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
        b6 = white * 0.115926
        lp += 0.35 * (pink - lp)

    out = [0.0] * total_samples
    for i in range(total_samples):
        white = rand() * 2.0 - 1.0
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
        b6 = white * 0.115926
        lp += 0.35 * (pink - lp)
        out[i] = lp
    return out


def _generate_brown_channel(total_samples: int, seed: int) -> list[float]:
    """Generate leaky-integrator Brownian (1/f²) noise with cozy low-pass warmth."""

    rng = random.Random(seed)
    rand = rng.random
    brown = 0.0
    warm = 0.0

    for _ in range(_NOISE_WARMUP_FRAMES):
        white = rand() * 2.0 - 1.0
        brown = 0.996 * brown + white * 0.045
        warm += 0.14 * (brown - warm)

    out = [0.0] * total_samples
    for i in range(total_samples):
        white = rand() * 2.0 - 1.0
        brown = 0.996 * brown + white * 0.045
        warm += 0.14 * (brown - warm)
        out[i] = warm
    return out


def _crossfade_and_pack_noise_tile(
    raw_left: list[float],
    raw_right: list[float],
    *,
    tile_frames: int,
    xfade_frames: int,
    target_rms: float,
    undertone_hz: tuple[float, float] | None = None,
    undertone_amp: float = 0.0,
) -> array.array[int]:
    """Equal-power crossfade stereo noise into a seamless loop, normalize, and pack."""

    half_pi = 0.5 * math.pi
    inv_xfade = 1.0 / xfade_frames
    sin = math.sin
    cos = math.cos
    tanh = math.tanh

    # Equal-power crossfade maintains constant RMS across the seam for decorrelated noise.
    for i in range(xfade_frames):
        angle = half_pi * (i * inv_xfade)
        fade_in = sin(angle)
        fade_out = cos(angle)
        raw_left[i] = raw_left[i] * fade_in + raw_left[tile_frames + i] * fade_out
        raw_right[i] = raw_right[i] * fade_in + raw_right[tile_frames + i] * fade_out

    loop_left = raw_left[:tile_frames]
    loop_right = raw_right[:tile_frames]

    # Remove residual DC offset and compute combined RMS for deterministic loudness.
    mean_l = sum(loop_left) / tile_frames
    mean_r = sum(loop_right) / tile_frames
    sq_sum = 0.0
    for i in range(tile_frames):
        lv = loop_left[i] - mean_l
        rv = loop_right[i] - mean_r
        loop_left[i] = lv
        loop_right[i] = rv
        sq_sum += lv * lv + rv * rv

    rms = math.sqrt(sq_sum / (2.0 * tile_frames))
    gain = (target_rms / rms) if rms > 1e-9 else 1.0
    inv_ceiling = 1.0 / 0.85
    scale_pcm = 0.85 * MAX_PCM16

    tile = array.array("h", [0]) * (tile_frames * CHANNELS)
    idx = 0
    if undertone_hz is not None and undertone_amp > 0.0:
        two_pi_inv_sr = (2.0 * math.pi) / SAMPLE_RATE_HZ
        w_l = two_pi_inv_sr * undertone_hz[0]
        w_r = two_pi_inv_sr * undertone_hz[1]
        for i in range(tile_frames):
            lv = int(tanh((loop_left[i] * gain + undertone_amp * sin(w_l * i)) * inv_ceiling) * scale_pcm)
            rv = int(tanh((loop_right[i] * gain + undertone_amp * sin(w_r * i)) * inv_ceiling) * scale_pcm)
            tile[idx] = lv
            tile[idx + 1] = rv
            idx += 2
    else:
        g_inv = gain * inv_ceiling
        for i in range(tile_frames):
            tile[idx] = int(tanh(loop_left[i] * g_inv) * scale_pcm)
            tile[idx + 1] = int(tanh(loop_right[i] * g_inv) * scale_pcm)
            idx += 2
    return tile


@lru_cache(maxsize=8)
def _base_tile_for_preset(preset: AmbientPresetId) -> array.array[int]:
    """Build and cache the deterministic seamless stereo PCM16 base tile."""

    if preset == "gamma_focus":
        return _build_binaural_tile(
            left_hz=200.0,
            right_hz=240.0,
            pad_root_hz=100.0,
            pad_fifth_hz=150.0,
        )
    if preset == "alpha_reading":
        return _build_binaural_tile(
            left_hz=180.0,
            right_hz=190.0,
            pad_root_hz=90.0,
            pad_fifth_hz=135.0,
        )

    tile_frames = SAMPLE_RATE_HZ * _NOISE_TILE_SECONDS
    xfade_frames = int(round(SAMPLE_RATE_HZ * _NOISE_XFADE_SECONDS))
    raw_len = tile_frames + xfade_frames

    if preset == "pink_rain":
        # Independent seeds guarantee true stereo decorrelation (L != R).
        raw_l = _generate_pink_channel(raw_len, seed=20270401)
        raw_r = _generate_pink_channel(raw_len, seed=20270402)
        return _crossfade_and_pack_noise_tile(
            raw_l,
            raw_r,
            tile_frames=tile_frames,
            xfade_frames=xfade_frames,
            target_rms=0.16,
        )
    if preset == "night_library":
        raw_l = _generate_brown_channel(raw_len, seed=20270501)
        raw_r = _generate_brown_channel(raw_len, seed=20270502)
        return _crossfade_and_pack_noise_tile(
            raw_l,
            raw_r,
            tile_frames=tile_frames,
            xfade_frames=xfade_frames,
            target_rms=0.15,
            undertone_hz=(110.0, 165.0),
            undertone_amp=0.022,
        )

    raise ApiError(422, "INVALID_REQUEST", f"Unsupported ambient preset: {preset!r}.")


@lru_cache(maxsize=4)
def _raised_cosine_fade_table(fade_frames: int) -> tuple[float, ...]:
    """Precompute a 0.0 -> 1.0 raised-cosine envelope (C¹ smooth, zero click)."""

    if fade_frames <= 0:
        return ()
    inv_n = math.pi / fade_frames
    cos = math.cos
    return tuple(0.5 * (1.0 - cos(inv_n * i)) for i in range(fade_frames))


def synthesize_ambient_wav(
    preset: AmbientPresetId,
    seconds: int = DEFAULT_DURATION_SECONDS,
) -> bytes:
    """Synthesize a real 16-bit 44.1kHz stereo RIFF WAVE PCM clip for ``preset``."""

    if preset not in _PRESET_MAP:
        raise ApiError(422, "INVALID_REQUEST", f"Unsupported ambient preset: {preset!r}.")
    if not isinstance(seconds, int) or seconds < MIN_DURATION_SECONDS or seconds > MAX_DURATION_SECONDS:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            f"seconds must be an integer between {MIN_DURATION_SECONDS} and {MAX_DURATION_SECONDS}.",
        )

    base_tile = _base_tile_for_preset(preset)
    tile_frames = len(base_tile) // CHANNELS
    total_frames = seconds * SAMPLE_RATE_HZ

    full_reps, rem_frames = divmod(total_frames, tile_frames)
    samples = base_tile * full_reps
    if rem_frames:
        samples.extend(base_tile[: rem_frames * CHANNELS])

    # Apply smooth 0.8s raised-cosine fade-in and fade-out at clip edges.
    fade_frames = min(int(round(FADE_SECONDS * SAMPLE_RATE_HZ)), total_frames // 2)
    fade_table = _raised_cosine_fade_table(fade_frames)
    last_frame_offset = (total_frames - 1) * CHANNELS

    for i, gain in enumerate(fade_table):
        head_idx = i * CHANNELS
        samples[head_idx] = int(samples[head_idx] * gain)
        samples[head_idx + 1] = int(samples[head_idx + 1] * gain)

        tail_idx = last_frame_offset - head_idx
        samples[tail_idx] = int(samples[tail_idx] * gain)
        samples[tail_idx + 1] = int(samples[tail_idx + 1] * gain)

    if sys.byteorder != "little":
        samples.byteswap()

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(CHANNELS)
        wav_file.setsampwidth(SAMPLE_WIDTH_BYTES)
        wav_file.setframerate(SAMPLE_RATE_HZ)
        wav_file.writeframes(samples.tobytes())
    return buffer.getvalue()


def format_srt_timestamp(ms: int) -> str:
    """Format non-negative milliseconds as SubRip ``HH:MM:SS,mmm``."""

    safe_ms = max(0, int(ms))
    hours, rem = divmod(safe_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1_000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d},{millis:03d}"


def format_lrc_timestamp(ms: int) -> str:
    """Format non-negative milliseconds as LRC ``[MM:SS.xx]``."""

    safe_ms = max(0, int(ms))
    total_cs = safe_ms // 10
    minutes, rem_cs = divmod(total_cs, 6_000)
    seconds, centis = divmod(rem_cs, 100)
    return f"[{minutes:02d}:{seconds:02d}.{centis:02d}]"


def _format_hms_clock(ms: int) -> str:
    safe_ms = max(0, int(ms))
    hours, rem = divmod(safe_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds = rem // 1_000
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}"


def estimate_line_duration_sec(text: str) -> float:
    """Estimate natural spoken duration in seconds for CJK / English script text."""

    cleaned = text.strip()
    cjk_count = len(_CJK_RE.findall(cleaned))
    latin_words = len(_LATIN_WORD_RE.findall(cleaned))
    pauses = min(12, len(_PAUSE_PUNCT_RE.findall(cleaned)))

    estimated = (cjk_count / 4.2) + (latin_words / 2.6) + (pauses * 0.15) + 0.6
    clamped = max(1.2, min(600.0, estimated))
    return round(clamped, 3)


def _clean_single_line(text: str) -> str:
    return _WHITESPACE_RE.sub(" ", text).strip()


def _clean_srt_body(text: str) -> str:
    """Keep SRT cues free of empty blank lines that would split SubRip blocks."""

    normalized_lines = [part.strip() for part in text.replace("\r\n", "\n").split("\n")]
    non_empty = [part for part in normalized_lines if part]
    return "\n".join(non_empty) if non_empty else text.strip()


def _build_slide_headline(text: str, max_chars: int = 44) -> str:
    single = _clean_single_line(text)
    first_clause = _HEADLINE_SPLIT_RE.split(single, maxsplit=1)[0].strip() or single
    if len(first_clause) <= max_chars:
        return first_clause
    return first_clause[: max_chars - 1].rstrip() + "…"


def _escape_md_cell(text: str) -> str:
    return _clean_single_line(text).replace("|", "\\|")


def _normalize_line_input(item: PodcastLineInput | dict[str, Any]) -> PodcastLineInput:
    if isinstance(item, PodcastLineInput):
        return item
    speaker = str(item.get("speakerName", item.get("speaker_name", ""))).strip()
    text = str(item.get("text", "")).strip()
    raw_duration = item.get("durationSec", item.get("duration_sec"))
    duration = float(raw_duration) if raw_duration is not None else None
    return PodcastLineInput(speaker_name=speaker, text=text, duration_sec=duration)


def build_tts_extension(
    model_config: ModelConfig,
    speakers: Sequence[str],
) -> dict[str, Any]:
    """Inspect runtime model config for OpenAI-compatible TTS availability.

    Performs zero network calls and NEVER exposes API keys or key suffixes.
    """

    provider = (model_config.provider or "").strip().lower()
    base_url = (model_config.base_url or "").strip().rstrip("/")
    available = provider == "openai" and model_config.api_key_configured and bool(base_url)
    mode: Literal["openai_compatible_ready", "local_script_only"] = (
        "openai_compatible_ready" if available else "local_script_only"
    )
    endpoint = f"{base_url}/audio/speech" if available else None

    recommended_voices = [
        {
            "speakerName": speaker,
            "suggestedVoice": _VOICE_POOL[idx % len(_VOICE_POOL)][0],
        }
        for idx, speaker in enumerate(speakers)
    ]

    if available:
        note = (
            "已检测到 OpenAI 兼容模型配置，可直接对接 /audio/speech 端点按分轨音色合成播客音频；"
            "API 密钥仅保留在服务端运行态，本导出响应不包含任何密钥信息。"
        )
    else:
        note = (
            "当前为本地确定性脚本模式（未启用带密钥的 OpenAI 兼容服务），"
            "已生成可直接导入剪映/PPT 的 SRT、LRC 与多轨脚本；如需在线语音合成，请在模型设置中配置 OpenAI 兼容服务。"
        )

    return {
        "available": available,
        "mode": mode,
        "provider": model_config.provider,
        "modelName": model_config.model_name,
        "audioSpeechEndpoint": endpoint,
        "recommendedVoices": recommended_voices,
        "note": note,
    }


def build_podcast_export(
    *,
    title: str,
    lines: Sequence[PodcastLineInput | dict[str, Any]],
    gap_sec: float = 0.3,
    model_config: ModelConfig,
) -> dict[str, Any]:
    """Build SRT, LRC, structured timeline, Jianying/PPT multitrack script & TTS extension."""

    clean_title = _clean_single_line(title)
    if not clean_title:
        raise ApiError(422, "INVALID_REQUEST", "title must not be blank.")
    if not lines:
        raise ApiError(422, "INVALID_REQUEST", "lines must contain at least one entry.")

    normalized_lines = [_normalize_line_input(item) for item in lines]
    gap_ms = max(0, int(round(float(gap_sec) * 1000)))

    speakers: list[str] = []
    speaker_to_track_id: dict[str, str] = {}
    speaker_to_voice_hint: dict[str, str] = {}
    track_segments_map: dict[str, list[dict[str, Any]]] = {}
    track_speaking_ms_map: dict[str, int] = {}

    for entry in normalized_lines:
        if entry.speaker_name not in speaker_to_track_id:
            speaker_idx = len(speakers)
            track_id = f"track-{speaker_idx + 1}"
            speakers.append(entry.speaker_name)
            speaker_to_track_id[entry.speaker_name] = track_id
            speaker_to_voice_hint[entry.speaker_name] = _VOICE_POOL[
                speaker_idx % len(_VOICE_POOL)
            ][1]
            track_segments_map[track_id] = []
            track_speaking_ms_map[track_id] = 0

    srt_blocks: list[str] = []
    lrc_lines: list[str] = [
        f"[ti:{clean_title.replace(']', '')}]",
        "[by:GoalRoute Audio Studio]",
    ]
    timeline: list[dict[str, Any]] = []
    slide_cues: list[dict[str, Any]] = []

    cursor_ms = 0
    last_end_ms = 0

    for cue_idx, entry in enumerate(normalized_lines, start=1):
        raw_duration_sec = (
            entry.duration_sec
            if entry.duration_sec is not None
            else estimate_line_duration_sec(entry.text)
        )
        # Enforce >= 1ms per cue so end > start strictly in both float seconds and SRT timecodes.
        duration_ms = max(1, int(round(raw_duration_sec * 1000)))
        start_ms = cursor_ms
        end_ms = start_ms + duration_ms

        start_sec = round(start_ms / 1000.0, 3)
        end_sec = round(end_ms / 1000.0, 3)
        duration_sec = round(duration_ms / 1000.0, 3)

        srt_start = format_srt_timestamp(start_ms)
        srt_end = format_srt_timestamp(end_ms)
        srt_range = f"{srt_start} --> {srt_end}"
        lrc_tag = format_lrc_timestamp(start_ms)

        track_id = speaker_to_track_id[entry.speaker_name]
        srt_body = _clean_srt_body(entry.text)
        single_line_text = _clean_single_line(entry.text)

        srt_blocks.append(f"{cue_idx}\n{srt_range}\n{entry.speaker_name}：{srt_body}")
        lrc_lines.append(f"{lrc_tag}{entry.speaker_name}：{single_line_text}")

        timeline.append(
            {
                "index": cue_idx,
                "speakerName": entry.speaker_name,
                "trackId": track_id,
                "text": entry.text,
                "startSec": start_sec,
                "endSec": end_sec,
                "durationSec": duration_sec,
                "srtStart": srt_start,
                "srtEnd": srt_end,
                "lrcTag": lrc_tag,
            }
        )

        track_segments_map[track_id].append(
            {
                "cueIndex": cue_idx,
                "startSec": start_sec,
                "endSec": end_sec,
                "durationSec": duration_sec,
                "srtRange": srt_range,
                "text": entry.text,
            }
        )
        track_speaking_ms_map[track_id] += duration_ms

        slide_cues.append(
            {
                "cueIndex": cue_idx,
                "timestamp": _format_hms_clock(start_ms),
                "speakerName": entry.speaker_name,
                "headline": _build_slide_headline(entry.text),
                "speakerNotes": entry.text,
            }
        )

        last_end_ms = end_ms
        cursor_ms = end_ms + gap_ms

    total_duration_sec = round(last_end_ms / 1000.0, 3)

    tracks: list[dict[str, Any]] = []
    for speaker in speakers:
        track_id = speaker_to_track_id[speaker]
        segments = track_segments_map[track_id]
        tracks.append(
            {
                "trackId": track_id,
                "speakerName": speaker,
                "segmentCount": len(segments),
                "totalSpeakingSec": round(track_speaking_ms_map[track_id] / 1000.0, 3),
                "voiceHint": speaker_to_voice_hint[speaker],
                "segments": segments,
            }
        )

    md_lines: list[str] = [
        f"# {clean_title}",
        "",
        f"- 总时长：`{total_duration_sec:.2f}s`（共 `{len(normalized_lines)}` 条台词，`{len(speakers)}` 位说话人）",
        f"- 适配工具：{' / '.join(_COMPATIBLE_TOOLS)}",
        "",
        "## 分轨配音总览（剪映 / 多轨工程）",
        "",
        "| 轨道 | 说话人 | 片段数 | 发言时长(s) | 推荐音色提示 |",
        "| :--- | :--- | ---: | ---: | :--- |",
    ]
    for track in tracks:
        md_lines.append(
            f"| `{track['trackId']}` | {_escape_md_cell(track['speakerName'])} "
            f"| {track['segmentCount']} | {track['totalSpeakingSec']:.2f} "
            f"| {_escape_md_cell(track['voiceHint'])} |"
        )

    md_lines.extend(
        [
            "",
            "## 时间轴脚本与 PPT 演说提示",
            "",
        ]
    )
    for cue in timeline:
        md_lines.append(
            f"- **#{cue['index']}** `{cue['srtStart']} --> {cue['srtEnd']}` "
            f"(`{cue['trackId']}` · {cue['speakerName']}): {_clean_single_line(cue['text'])}"
        )

    multitrack_script: dict[str, Any] = {
        "formatVersion": _MULTITRACK_FORMAT_VERSION,
        "compatibleTools": list(_COMPATIBLE_TOOLS),
        "totalDurationSec": total_duration_sec,
        "tracks": tracks,
        "slideCues": slide_cues,
        "scriptMarkdown": "\n".join(md_lines),
    }

    tts_extension = build_tts_extension(model_config, speakers)

    return {
        "title": clean_title,
        "lineCount": len(normalized_lines),
        "speakerCount": len(speakers),
        "speakers": speakers,
        "totalDurationSec": total_duration_sec,
        "srt": "\n\n".join(srt_blocks) + "\n",
        "lrc": "\n".join(lrc_lines) + "\n",
        "timeline": timeline,
        "multitrackScript": multitrack_script,
        "ttsExtension": tts_extension,
    }


__all__ = [
    "AMBIENT_PRESETS",
    "AmbientPresetId",
    "AmbientPresetMode",
    "AmbientPresetSpec",
    "BIT_DEPTH",
    "CHANNELS",
    "DEFAULT_DURATION_SECONDS",
    "FADE_SECONDS",
    "MAX_DURATION_SECONDS",
    "MAX_PCM16",
    "MIN_DURATION_SECONDS",
    "PRESET_IDS",
    "PodcastLineInput",
    "SAMPLE_RATE_HZ",
    "SAMPLE_WIDTH_BYTES",
    "build_podcast_export",
    "build_tts_extension",
    "estimate_line_duration_sec",
    "format_lrc_timestamp",
    "format_srt_timestamp",
    "list_ambient_presets",
    "synthesize_ambient_wav",
]
