"""Render the current public diagram using the approved logical layout."""
from pathlib import Path
import sys


TARGET = Path(__file__).with_name("oneearth-unified-executor-target.svg")
LIVE_LABELS = {
    "OneEarth 目标架构": "OneEarth 架构",
    "目标架构": "架构",
    "目标链路": "已实现链路",
    "OneEarth 运行时": "OneEarth 运行时 · 5474",
    "统一能力调用与回执": "默认 Flash v12 · 原回执",
    "Codex / Claude Code / …": "OneEarth 内置执行器",
    "推理与生成": "默认 DeepSeek Flash",
    "时空数据服务": "时空数据服务 · 5476",
    "目录、论文线索与材料出处": "目录、论文线索与出处 · 5475",
    "目标设计  ·  已在隔离环境验证单个资料操作的受理和原轮续接":
        "v0.4.1 逻辑架构  ·  端口以 Mac mini 常驻配置为例",
}
# The deployed worker can resume the original executor from a saved checkpoint.
WORKER_RESUME = (
    '<path id="worker-adapter-resume" d="M1074 606 H1088 V358 H1074" fill="none" '
    'stroke="#5d4796" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" '
    'marker-end="url(#executor)"/>\n'
)
LIVE_NOTES = (
    '<text x="1112" y="511" fill="#5d4796" font-size="16" font-weight="550">依赖回执</text>\n'
    '<text x="1112" y="535" fill="#5d4796" font-size="16" font-weight="550">续接原会话</text>\n'
    '<text x="1244" y="375" fill="#405a51" font-size="16">'
    'Codex / Claude Code 按部署配置启用</text>\n'
)


def render() -> str:
    diagram = TARGET.read_text(encoding="utf-8")
    for target_label, live_label in LIVE_LABELS.items():
        target_text = f">{target_label}<"
        if diagram.count(target_text) != 1:
            raise ValueError(f"Expected a unique diagram label: {target_label}")
        diagram = diagram.replace(target_text, f">{live_label}<")


    diagram = diagram.replace(
        "专业服务结果进入原操作记录，运行时把依赖的回执经适配层交回原执行器。",
        "专业服务结果进入原操作记录。后台 Worker 从检查点恢复原轮，经适配层把依赖回执交回原执行器。",
    )
    diagram = diagram.replace('<rect id="workbench"', WORKER_RESUME + '<rect id="workbench"', 1)
    return diagram.replace("</svg>", LIVE_NOTES + "</svg>", 1)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(f"Usage: {Path(sys.argv[0]).name} OUTPUT.svg")
    Path(sys.argv[1]).write_text(render(), encoding="utf-8")
