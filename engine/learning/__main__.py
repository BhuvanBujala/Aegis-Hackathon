import argparse
import json
import os
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m engine.learning", description="Train the model that ranks changed code.")
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("build", help="measure the snippets and collect package code")
    build.add_argument("python_packages", type=Path, help="a site-packages folder")
    build.add_argument("javascript_packages", type=Path, help="a node_modules folder")
    commands.add_parser("train", help="test and train the model that ships with Aegis")
    exam = commands.add_parser("exam", help="check the finished model on newer snippets and unseen code")
    exam.add_argument("npm", type=Path, help="the node_modules folder inside npm itself")
    commands.add_parser("retrain", help="learn from the checks confirmed on this machine")
    args = parser.parse_args()
    if args.command == "build":
        from .dataset import build as build_data
        base = build_data(args.python_packages, args.javascript_packages)
        result = {"snippets": len(base["snippets"]), "packages": len(base["packages"]),
                  "packageBlocks": sum(len(item["blocks"]) for item in base["packages"])}
    elif args.command == "train":
        from .train import train
        result = train()
    elif args.command == "exam":
        from .exam import exam
        result = exam(args.npm)
    else:
        from .train import retrain
        data = Path(os.environ.get("AEGIS_DATA_DIR", Path(__file__).parents[1] / ".data")).resolve()
        kept, result = retrain(data / "learning")
        result = {"newModelInUse": kept, **result}
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
