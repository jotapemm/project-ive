"""A leitura do boleto: valor e vencimento saem da linha digitável, sem modelo."""

from datetime import date
from decimal import Decimal

from ive import boleto

# Linha inventada. Fator 1666 na base nova (22/02/2025 = 1000) é 20/12/2026.
LINHA = "34191.79001 01043.510047 91020.150008 1 16660000124000"


def test_le_valor_e_vencimento_da_linha_digitavel():
    b = boleto.ler(f"Pagador\nCliente Teste\n{LINHA}\n", date(2026, 12, 1))
    assert b.valor == Decimal("1240.00")
    assert b.vencimento == date(2026, 12, 20)


def test_fator_antigo_vale_para_boleto_de_antes_da_virada():
    # Fator 9999 na base antiga (07/10/1997) foi 21/02/2025, a véspera da virada.
    linha = "34191.79001 01043.510047 91020.150008 1 99990000050000"
    b = boleto.ler(linha, date(2025, 2, 10))
    assert b.vencimento == date(2025, 2, 21)
    assert b.valor == Decimal("500.00")


def test_linha_sem_espacos_nem_pontos_tambem_vale():
    b = boleto.ler(LINHA.replace(" ", "").replace(".", ""), date(2026, 12, 1))
    assert b.vencimento == date(2026, 12, 20)


def test_sem_linha_digitavel_nao_inventa():
    assert boleto.ler("Recibo sem código de barras. Valor R$ 10,00", date(2026, 12, 1)) is None


def test_documentos_saem_so_com_digitos():
    texto = f"Pagador: Cliente 12.345.678/0001-90 e sócio 123.456.789-09\n{LINHA}"
    b = boleto.ler(texto, date(2026, 12, 1))
    assert b.documentos == frozenset({"12345678000190", "12345678909"})
