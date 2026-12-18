"""
Log de auditoria, e a fonte da memória da IVE.

Tudo o que passa por ela é guardado, sempre e sem perguntar. Mas nada volta
sozinho: uma conversa nova começa limpa, e o passado só entra quando o modelo
vai buscar (ive/tools/historico.py). Despejar o histórico em toda conversa
contaminaria uma tarefa com a outra.

Sem isso você não responde "esse boleto foi enviado pra quem?" daqui a 3 meses.
"""

import json
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from . import config

_SCHEMA = """
CREATE TABLE IF NOT EXISTS execucoes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    iniciada_em   TEXT NOT NULL,
    encerrada_em  TEXT,
    usuario       TEXT,
    pedido        TEXT NOT NULL,
    resposta      TEXT,
    modelo        TEXT,
    tokens_in     INTEGER DEFAULT 0,
    tokens_out    INTEGER DEFAULT 0,
    status        TEXT DEFAULT 'em_andamento'
);

CREATE TABLE IF NOT EXISTS chamadas (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    execucao_id  INTEGER NOT NULL REFERENCES execucoes(id),
    momento      TEXT NOT NULL,
    ferramenta   TEXT NOT NULL,
    entrada      TEXT,
    saida        TEXT,
    erro         TEXT,
    ms           INTEGER
);

CREATE INDEX IF NOT EXISTS idx_chamadas_exec ON chamadas(execucao_id);

-- O que a PESSOA decidiu: aprovou o plano? aprovou o passo? a escrita
-- fora do plano? Junto com as chamadas, responde "quem autorizou isso?".
-- `dados` guarda o que ela viu na hora (o plano inteiro, por exemplo).
CREATE TABLE IF NOT EXISTS decisoes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    execucao_id  INTEGER NOT NULL REFERENCES execucoes(id),
    momento      TEXT NOT NULL,
    tipo         TEXT NOT NULL,
    resumo       TEXT,
    aprovado     INTEGER NOT NULL,
    motivo       TEXT,
    dados        TEXT
);

CREATE INDEX IF NOT EXISTS idx_decisoes_exec ON decisoes(execucao_id);
"""


def _conectar(caminho: Optional[Path] = None) -> sqlite3.Connection:
    con = sqlite3.connect(caminho or config.BANCO)
    con.row_factory = sqlite3.Row
    return con


# Colunas que entraram depois do banco já existir. CREATE TABLE IF NOT EXISTS
# não mexe em tabela que já está lá, então a adição tem que ser explícita.
_COLUNAS_NOVAS = {
    "cache_criacao": "INTEGER DEFAULT 0",
    "cache_leitura": "INTEGER DEFAULT 0",
    # A sessão a que o turno pertence (ive/sessao.py). Vazia nas execuções
    # de um turno só: /executar, a voz e o terminal.
    "sessao": "TEXT",
}


def inicializar(caminho: Optional[Path] = None) -> None:
    with _conectar(caminho) as con:
        con.executescript(_SCHEMA)
        existentes = {r["name"] for r in con.execute("PRAGMA table_info(execucoes)")}
        for nome, tipo in _COLUNAS_NOVAS.items():
            if nome not in existentes:
                con.execute(f"ALTER TABLE execucoes ADD COLUMN {nome} {tipo}")


def _agora() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _resumir(valor: Any, limite: int = 4000) -> str:
    """Log é pra auditoria, não pra dump. Corta o que for gigante."""
    texto = valor if isinstance(valor, str) else json.dumps(
        valor, ensure_ascii=False, default=str
    )
    if len(texto) > limite:
        return texto[:limite] + f"... [+{len(texto) - limite} chars cortados]"
    return texto


def abrir_execucao(pedido: str, usuario: str = "local",
                   modelo: Optional[str] = None,
                   sessao: Optional[str] = None) -> int:
    with _conectar() as con:
        cur = con.execute(
            "INSERT INTO execucoes (iniciada_em, usuario, pedido, modelo, sessao) "
            "VALUES (?,?,?,?,?)",
            (_agora(), usuario, pedido, modelo or config.MODELO, sessao),
        )
        return cur.lastrowid


def registrar_chamada(
    execucao_id: int,
    ferramenta: str,
    entrada: Any,
    saida: Any = None,
    erro: Optional[str] = None,
    ms: int = 0,
    inteira: bool = False,
) -> None:
    """
    inteira: guarda a saída sem o corte de sempre. É para tabela: cortada, a
    conversa antiga abriria sem ela. Ainda há um teto, contra o absurdo.
    """
    with _conectar() as con:
        con.execute(
            "INSERT INTO chamadas "
            "(execucao_id, momento, ferramenta, entrada, saida, erro, ms) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                execucao_id,
                _agora(),
                ferramenta,
                _resumir(entrada),
                _resumir(saida, 2_000_000 if inteira else 4000) if saida is not None else None,
                erro,
                ms,
            ),
        )


def registrar_decisao(
    execucao_id: int,
    tipo: str,
    resumo: str,
    aprovado: bool,
    motivo: str = "",
    dados: Any = None,
) -> None:
    """tipo: 'plano', 'passo', 'fora_do_plano' ou 'mundo'."""
    with _conectar() as con:
        con.execute(
            "INSERT INTO decisoes "
            "(execucao_id, momento, tipo, resumo, aprovado, motivo, dados) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                execucao_id,
                _agora(),
                tipo,
                _resumir(resumo),
                int(aprovado),
                motivo,
                _resumir(dados) if dados is not None else None,
            ),
        )


def fechar_execucao(
    execucao_id: int,
    resposta: str,
    tokens_in: int = 0,
    tokens_out: int = 0,
    status: str = "ok",
    cache_criacao: int = 0,
    cache_leitura: int = 0,
) -> None:
    with _conectar() as con:
        con.execute(
            "UPDATE execucoes SET encerrada_em=?, resposta=?, tokens_in=?, "
            "tokens_out=?, status=?, cache_criacao=?, cache_leitura=? WHERE id=?",
            (_agora(), _resumir(resposta), tokens_in, tokens_out, status,
             cache_criacao, cache_leitura, execucao_id),
        )


def historico(limite: int = 20) -> list:
    with _conectar() as con:
        return [dict(r) for r in con.execute(
            "SELECT id, iniciada_em, usuario, pedido, status, "
            "tokens_in, tokens_out FROM execucoes "
            "ORDER BY id DESC LIMIT ?", (limite,)
        )]


def conversas(limite: int = 60) -> list[dict]:
    """Uma linha por conversa, da mais nova para a mais velha."""
    with _conectar() as con:
        return [dict(r) for r in con.execute(
            # Com um só MAX ou MIN na consulta, o SQLite tira as outras colunas
            # da linha que o deu: `pedido` é o do primeiro turno.
            "SELECT sessao, pedido, MIN(id) AS primeiro, COUNT(*) AS turnos, "
            "iniciada_em FROM execucoes WHERE sessao IS NOT NULL "
            "GROUP BY sessao ORDER BY primeiro DESC LIMIT ?", (limite,)
        )]


def conversa(sessao: str) -> list[dict]:
    """Os turnos de uma conversa, cada um com o rastro inteiro. Ver detalhe()."""
    with _conectar() as con:
        ids = [r["id"] for r in con.execute(
            "SELECT id FROM execucoes WHERE sessao=? ORDER BY id", (sessao,))]
    return [d for i in ids if (d := detalhe(i)) is not None]


def passado() -> list[dict]:
    """
    Tudo o que já terminou, do mais novo ao mais velho, com o que foi lido e
    decidido. A execução em andamento fica de fora: é a própria pergunta.

    Lê o banco inteiro a cada busca. Com uma empresa por instalação dá conta;
    se um dia pesar, o caminho é um índice de texto (FTS5) aqui dentro.
    """
    with _conectar() as con:
        linhas = [dict(r) | {"chamadas": [], "decisoes": []} for r in con.execute(
            "SELECT id, iniciada_em, pedido, resposta, status FROM execucoes "
            "WHERE status <> 'em_andamento' ORDER BY iniciada_em DESC, id DESC"
        )]
        por_id = {e["id"]: e for e in linhas}
        for tabela, colunas in (("chamadas", "ferramenta, entrada, saida"),
                                ("decisoes", "resumo, aprovado, motivo")):
            for r in con.execute(
                    f"SELECT execucao_id, {colunas} FROM {tabela} ORDER BY id"):
                if r["execucao_id"] in por_id:
                    por_id[r["execucao_id"]][tabela].append(dict(r))
        return linhas


def tudo() -> list[dict]:
    """
    Cada pedido com TODO o texto guardado dele junto, inclusive o que está em
    andamento. É para o suporte achar quem cita um cliente (ive/memoria.py).
    """
    with _conectar() as con:
        linhas = {r["id"]: dict(r) for r in con.execute(
            "SELECT id, iniciada_em, pedido, resposta, usuario, sessao "
            "FROM execucoes ORDER BY id")}
        textos = {i: [e["pedido"], e["resposta"], e["usuario"]]
                  for i, e in linhas.items()}
        for consulta in (
            "SELECT execucao_id, entrada, saida, erro FROM chamadas",
            "SELECT execucao_id, resumo, motivo, dados FROM decisoes",
        ):
            for r in con.execute(consulta):
                if r["execucao_id"] in textos:
                    textos[r["execucao_id"]] += list(r)[1:]
    return [e | {"texto": "\n".join(t for t in textos[i] if t)}
            for i, e in linhas.items()]


def apagar(ids: list[int]) -> None:
    """
    Apaga estes pedidos de verdade, sem deixar o texto no arquivo.

    O DELETE comum só marca o espaço como livre. secure_delete escreve zeros
    por cima, e o VACUUM refaz o arquivo sem os buracos.
    """
    con = _conectar()
    try:
        con.execute("PRAGMA secure_delete = ON")
        with con:  # tudo ou nada: se falhar no meio, volta
            for tabela, coluna in (("chamadas", "execucao_id"),
                                   ("decisoes", "execucao_id"), ("execucoes", "id")):
                con.executemany(f"DELETE FROM {tabela} WHERE {coluna}=?",
                                [(i,) for i in ids])
        con.execute("VACUUM")
    finally:
        con.close()


def detalhe(execucao_id: int) -> Optional[dict]:
    """
    Uma execução com todas as chamadas de ferramenta que ela fez.

    É isto que responde "esse boleto foi enviado pra quem?" três meses
    depois — o rastro completo, não só a resposta final.
    """
    with _conectar() as con:
        linha = con.execute(
            "SELECT * FROM execucoes WHERE id=?", (execucao_id,)
        ).fetchone()
        if linha is None:
            return None
        chamadas = con.execute(
            "SELECT momento, ferramenta, entrada, saida, erro, ms "
            "FROM chamadas WHERE execucao_id=? ORDER BY id", (execucao_id,)
        )
        decisoes = con.execute(
            "SELECT momento, tipo, resumo, aprovado, motivo, dados "
            "FROM decisoes WHERE execucao_id=? ORDER BY id", (execucao_id,)
        )
        return {
            **dict(linha),
            "chamadas": [dict(c) for c in chamadas],
            "decisoes": [dict(d) for d in decisoes],
        }
