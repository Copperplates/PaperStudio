from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, List, Set

from .vault_service import get_paper_note, list_vault_papers

WIKILINK_RE = re.compile(r"\[\[([^\]|]+)(?:\|[^\]]+)?\]\]")


def build_knowledge_graph() -> Dict[str, Any]:
    """
    Build a general-purpose knowledge graph dynamically from any Markdown literature vault.
    Nodes:
      - paper nodes (colored by reading status / grouped by topic or folder)
      - topic hub nodes (dynamically discovered from frontmatter `topic` or folder)
    Edges:
      - paper -> topic hub (`belongs_to`)
      - paper -> paper via `[[wikilink]]` references (`cites`)
      - paper -> paper sharing non-generic tags (`related_tag`, capped for clarity)
    """
    from .catalog import library
    papers = library()
    nodes: List[Dict[str, Any]] = []
    edges: List[Dict[str, Any]] = []
    topics_seen: Dict[str, int] = {}

    # Map stem / normalized title -> paper_id for wikilink resolution
    stem_to_id: Dict[str, str] = {}
    for p in papers:
        stem = Path(p.get("rel_path") or p["title"]).stem
        stem_to_id[stem.lower()] = p["id"]
        stem_to_id[p["title"].lower()] = p["id"]

    # Collect topics dynamically
    for p in papers:
        topic = (p.get("topic") or p.get("folder") or "未分类").strip()
        topics_seen[topic] = topics_seen.get(topic, 0) + 1

    # Add topic hub nodes
    for topic, count in sorted(topics_seen.items(), key=lambda x: (-x[1], x[0])):
        nodes.append(
            {
                "id": f"topic::{topic}",
                "kind": "topic",
                "label": topic,
                "count": count,
            }
        )

    # Add paper nodes + topic edges + wikilink edges
    edge_keys: Set[str] = set()
    for p in papers:
        topic = (p.get("topic") or p.get("folder") or "未分类").strip()
        nodes.append(
            {
                "id": p["id"],
                "kind": "paper",
                "label": p["title"],
                "short_label": (p["title"][:34] + "…") if len(p["title"]) > 35 else p["title"],
                "topic": topic,
                "venue": p.get("venue") or "",
                "priority": p.get("priority") or "",
                "status": p.get("status") or "unread",
                "has_en_pdf": p.get("has_en_pdf", False),
                "has_zh_pdf": p.get("has_zh_pdf", False),
                "paper": p,
            }
        )

        # Edge to topic hub
        ek = f"{p['id']}->topic::{topic}"
        if ek not in edge_keys:
            edge_keys.add(ek)
            edges.append(
                {
                    "source": p["id"],
                    "target": f"topic::{topic}",
                    "kind": "belongs_to",
                }
            )

        # Parse wikilinks inside note body
        try:
            note = get_paper_note(p["id"])
            for target_raw in WIKILINK_RE.findall(note.get("content", "")):
                t_id = stem_to_id.get(target_raw.strip().lower())
                if t_id and t_id != p["id"]:
                    lk = f"{p['id']}->{t_id}"
                    if lk not in edge_keys:
                        edge_keys.add(lk)
                        edges.append(
                            {
                                "source": p["id"],
                                "target": t_id,
                                "kind": "wikilink",
                            }
                        )
        except Exception:
            pass

    groups = {}
    for paper in papers:
        for tag in paper.get("tags") or []:
            groups.setdefault(str(tag), set()).add(paper["id"])
    for tag, members in groups.items():
        if len(members) > 1:
            hub = "tag::" + tag
            nodes.append(dict(id=hub, kind="topic", label="#" + tag, count=len(members)))
            edges.extend(dict(source=member,target=hub,kind="tag") for member in members)
    return {
        "nodes": nodes,
        "edges": edges,
        "topics": [
            {"name": k, "count": v}
            for k, v in sorted(topics_seen.items(), key=lambda x: (-x[1], x[0]))
        ],
        "stats": {
            "total_papers": len(papers),
            "done": sum(1 for p in papers if p.get("status") == "done"),
            "reading": sum(1 for p in papers if p.get("status") == "reading"),
            "unread": sum(1 for p in papers if p.get("status") not in ("done", "reading")),
        },
    }
