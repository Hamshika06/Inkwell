# Inkwell

Inkwell helps people understand privacy policies by organizing relevant passages into topics, surfacing key findings with quoted evidence, and suggesting possible privacy actions.

**Live app:** https://inkwell-846713605562.us-east1.run.app/

## Setup

Run locally with Python 3.10 from the repository root:

```sh
python3.10 -m venv api/.venv
api/.venv/bin/pip install -r api/requirements-encoders.txt
api/.venv/bin/uvicorn api.app:app --port 7860
```

Then open http://localhost:7860. On first startup, the server downloads the model weights. See the repository’s `Documentation/DEPLOYMENT.md` for deployment and authentication setup.
