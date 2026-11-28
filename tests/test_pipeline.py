import logging
import os
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import pipeline_vine as pv  # noqa: E402


class TestAvance(unittest.TestCase):
    def test_barra_inicio_sin_estimacion(self):
        self.assertEqual(pv.barra_avance(0, 10, time.monotonic()), "░" * 20 + "   0%")

    def test_barra_mitad_con_estimacion(self):
        texto = pv.barra_avance(5, 10, time.monotonic() - 50)
        self.assertTrue(texto.startswith("█" * 10 + "░" * 10 + "  50%"))
        self.assertIn("~50 s restantes", texto)

    def test_barra_completa(self):
        self.assertEqual(pv.barra_avance(10, 10, time.monotonic()), "█" * 20 + " 100%")

    def test_duracion(self):
        self.assertEqual(pv._duracion(45), "45 s")
        self.assertEqual(pv._duracion(185), "3 min 05 s")

    def test_formato_salto_antes_de_hora(self):
        rec = logging.LogRecord("x", logging.INFO, "", 0, "\nHola", None, None)
        texto = pv._Formato("%(asctime)s %(message)s", "%H:%M:%S").format(rec)
        self.assertTrue(texto.startswith("\n"))
        self.assertTrue(texto.endswith(" Hola"))

    def test_corte_temprano_por_defecto(self):
        src = open(pv.__file__, encoding="utf-8").read()
        self.assertIn('"--corte-temprano", type=int, default=3', src)

if __name__ == "__main__":
    unittest.main()
