"""Where the served model's weights come from: a mounted folder (INKWELL_WEIGHTS_DIR) or Hugging Face."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

try:
    import api.app as module
except ImportError:  # The API is optional for the research pipeline's environment.
    raise unittest.SkipTest("API packages not installed")
from inkwell.common import CLASSES


class Fake:
    def __init__(self, path, weights=None):
        self.path, self.weights, self.labels = Path(path), weights, CLASSES


def weights_folder(root, complete=True):
    (root / "model").mkdir(parents=True)
    (root / "tokenizer").mkdir()
    if complete:
        (root / "model" / "config.json").write_text("{}")
    return root


class WeightsDirTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        patches = [mock.patch.object(module, "Predictor", Fake),
                   mock.patch.object(module.importlib.util, "find_spec", return_value=object()),
                   mock.patch.object(module, "fetch", return_value=Path("/downloaded"))]
        for p in patches:
            p.start(); self.addCleanup(p.stop)

    def test_mounted_folder_is_used_without_downloading(self):
        folder = weights_folder(self.tmp / "bucket")
        with mock.patch.object(module, "WEIGHTS_DIR", str(folder)):
            predictor = module.load("roberta")
        self.assertEqual(predictor.weights, folder)
        self.assertEqual(predictor.path, module.RUNS / "roberta-five-class-seed42")  # metadata from the image
        module.fetch.assert_not_called()

    def test_unset_downloads_from_hugging_face(self):
        with mock.patch.object(module, "WEIGHTS_DIR", ""):
            predictor = module.load("roberta")
        self.assertEqual((predictor.path, predictor.weights), (Path("/downloaded"), None))

    def test_incomplete_mount_falls_back_to_hugging_face(self):
        folder = weights_folder(self.tmp / "bucket", complete=False)
        with mock.patch.object(module, "WEIGHTS_DIR", str(folder)):
            predictor = module.load("roberta")
        self.assertEqual(predictor.path, Path("/downloaded"))
        module.fetch.assert_called_once()

    def test_missing_mount_falls_back_to_hugging_face(self):
        with mock.patch.object(module, "WEIGHTS_DIR", str(self.tmp / "not-mounted")):
            self.assertEqual(module.load("roberta").path, Path("/downloaded"))


if __name__ == "__main__":
    unittest.main()
