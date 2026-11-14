"""The product's single calendar timezone.

"今天", 逾期判定与按日查询都以此为准；不要在路由或服务里再各自
`ZoneInfo("Asia/Shanghai")` 一份，否则跨 UTC 日界时会出现第二个口径。
"""

from zoneinfo import ZoneInfo

USER_TIMEZONE = ZoneInfo("Asia/Shanghai")
