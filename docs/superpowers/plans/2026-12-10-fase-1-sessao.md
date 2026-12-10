# Fase 1 — tarefa como sessão, plano como contrato · Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a IVE passa a trabalhar em sessões de vários turnos, propõe um plano estruturado antes de escrever, executa no modo passo a passo ou automático com o plano valendo como contrato, pode ser parada a qualquer momento, recebe anexos e escreve no Excel ao vivo.

**Architecture:** o `loop.rodar()` vira a classe `Tarefa`, que guarda o histórico entre turnos e julga cada escrita contra o plano aprovado (`ive/plano.py`). A `Sessao` (`ive/sessao.py`) roda cada turno numa thread, transforma pedidos de aprovação em perguntas que esperam a pessoa e publica tudo como eventos. A interface ouve esses eventos por SSE e responde por rotas novas. O plano chega pela ferramenta de controle `propor_plano`, em modo estrito, e quem a intercepta é o loop: ela não entra no `registry`.

**Tech Stack:** Python 3.14, FastAPI (`StreamingResponse` para SSE), SQLite, xlwings (COM do Excel), SDK `anthropic` (ferramenta com `strict: true`); React 19 + TypeScript + Vite, com `EventSource` nativo.

**Spec:** `docs/superpowers/specs/2026-12-10-adaptacao-ive-design.md` (seções 5.1–5.5, 5.8 e a fase 1 da seção 7).

## Ajustes ao desenho

O plano muda o desenho em dois pontos. O dono precisa ver os dois antes de aprovar.

- **§5.3, "plano sempre que escreve":** um pedido que é **uma única ação de `mundo`** (ex.: "toca Clube da Esquina") vai direto, sem plano. Essa ação já é confirmada sozinha, ou liberada pela interface. Exigir plano antes dela quebraria o modo voz, que usa `/executar`, onde não há ninguém pra aprovar plano.
- **§5.4, "o portão muda de assinatura":** o portão continua recebendo um único `Pedido`, que passa a carregar o `tipo` (`passo` / `fora_do_plano` / `mundo`) e o `passo` do plano. Quem confronta a chamada com o plano é o loop. O portão só decide. Assim a CLI e os testes antigos continuam funcionando.

## Global Constraints

- Testes: `.venv\Scripts\python -m pytest -q`. Antes da fase 1 são **51 passando**, e nenhum pode quebrar.
- Dependência nova: **só `xlwings>=0.37`** no Python. Nenhuma no `ui/`.
- Os testes automáticos nunca abrem o Excel, nunca chamam a API da Anthropic e nunca tocam música. Isso fica pra verificação final (Tarefa 10).
- Falha fechada: esquecer um portão ou um decisor de plano nunca vira permissão (`negar_tudo`, `recusar_plano`).
- Strings exatas, usadas em Python e em TypeScript:
  - níveis de efeito `leitura` · `rascunho` · `mundo`;
  - modos `automatico` · `passo_a_passo`;
  - categorias de limite `falta_mao` · `falta_acesso` · `fora_do_escopo`;
  - tipos de pedido `passo` · `fora_do_plano` · `mundo`;
  - estados da sessão `pronta` · `rodando` · `esperando_voce` · `encerrada`;
  - ferramenta de controle `propor_plano`.
- Rascunho é exatamente o que o `excel.py` faz: cópia `<nome> (rascunho IVE).xlsx`, AutoSalvamento desligado, e a IVE nunca salva.
- Anexos ficam em `dados/anexos/<id da sessão>/`, só com as extensões de `EXTENSOES_PERMITIDAS`, até `IVE_MAX_ANEXO_MB` (padrão 25).
- Servidor só em 127.0.0.1. Toda rota de sessão devolve 404 para id inexistente.
- `dados/` nunca vai pro git.
- **O dono digita o código, testes incluídos.** O executor entrega cada passo como trecho, explica a sintaxe nova, confere o arquivo lendo do disco e roda os comandos. Arquivo pronto, só quando o dono pedir.
- **Commit só com o sim do dono.** Antes da Tarefa 1, criar o ramo `fase-1-sessao`, também com o sim dele. As mensagens seguem o estilo do histórico (uma frase que explica o porquê) e terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **PARAR no meio de um lote de chamadas e depois mandar outra mensagem na mesma sessão.** A conversa continua sem 400 da API: nenhum `tool_use` fica sem `tool_result`, e nunca aparecem dois turnos `user` seguidos. Teste na Tarefa 5.
2. **O mesmo arquivo escrito de jeitos diferentes** (`clientes_agosto.xlsx`, `./Clientes_Agosto.xlsx`, `clientes_agosto (rascunho IVE).xlsx`). Os três contam como o mesmo alvo do plano, e um arquivo diferente nunca conta. Teste na Tarefa 2.
3. **O navegador reconecta o canal de eventos** (proxy do Vite, rede oscilando). Nenhum evento se repete e nenhum se perde: vale o `Last-Event-ID`. Teste na Tarefa 7.
4. **A pessoa fecha a conversa com uma pergunta pendente.** A thread do turno termina, a pergunta conta como negada, nada é executado, e o estado fica `encerrada`, não volta pra `pronta`. Teste na Tarefa 6.
5. **Anexo com nome estranho** (`Relatório final (1).pdf`, `..\..\x.pdf`, `nota.xml`, mesmo nome duas vezes):
   - acentos, espaços e parênteses funcionam;
   - um caminho embutido no nome vira só o nome;
   - tipo fora da lista é recusado com 415;
   - mesmo nome substitui o anterior.

   Teste na Tarefa 6.

## Mapa de arquivos

| arquivo | papel |
|---|---|
| `ive/registry.py` | níveis de efeito e o `Alvo` de cada chamada |
| `ive/seguranca.py` | `MARCA_RASCUNHO` e `chave_de_arquivo` (um arquivo, uma chave) |
| `ive/tools/excel.py` *(novo, digitado do esqueleto)* | `escrever_celulas`, nível `rascunho` |
| `ive/plano.py` *(novo)* | o plano, a ferramenta `propor_plano` e o contrato (`classificar`) |
| `ive/aprovacao.py` | `Pedido` com tipo e passo; decisão de plano |
| `ive/logdb.py` | coluna `sessao`; tabela `decisoes` |
| `ive/motores/*.py` | `anotar_pedido` (turno novo na mesma conversa) |
| `ive/loop.py` | `Tarefa` com turnos, plano, contrato e PARAR; `rodar()` vira atalho |
| `ive/sessao.py` *(novo)* | thread do turno, perguntas que esperam, eventos, anexos |
| `ive/servidor.py` | rotas `/sessoes/...` |
| `ui/src/api.ts`, `ui/src/Plano.tsx` *(novo)*, `ui/src/App.tsx` | sessão na tela |
| `tests/conftest.py` *(novo)* | `MotorRoteiro` e ferramentas falsas |

---

### Tarefa 1: Três níveis de efeito

**Files:**
- Modify: `ive/registry.py`; `ive/tools/spotify.py:155` (`escrita=True` → `efeito="mundo"`); `ive/servidor.py:139-144` (`/ferramentas` devolve `efeito`); `main.py:23-29` (mostra o nível); `ui/src/api.ts` (`Ferramenta.efeito`)
- Test: `tests/test_ferramentas.py`, `tests/test_aprovacao.py` (a fixture passa a usar `efeito="mundo"`)

**Interfaces:**
- Produces:
  - `EFEITOS = ("leitura", "rascunho", "mundo")`;
  - `@dataclass(frozen=True) class Alvo: arquivo: str; enderecos: tuple[str, ...] = ()`;
  - `ferramenta(nome, descricao, schema, efeito: str = "leitura", alvo: Callable[[dict], Alvo] | None = None)`. Lança `ValueError` se o efeito estiver fora de `EFEITOS`, ou se for `rascunho` sem `alvo`;
  - `efeito(nome) -> str`, que lança `FerramentaDesconhecida`;
  - `eh_escrita(nome) -> bool`, que vale `efeito(nome) != "leitura"`;
  - `alvo_de(nome, entrada) -> Alvo | None`;
  - `especificacao_para_api()` prefixa a descrição com `"[rascunho] "` ou `"[mundo] "`.

- [ ] **Step 1: Escrever os testes**

```python
SCHEMA_VAZIO = {"type": "object", "properties": {}, "required": []}

def test_efeito_invalido_recusado():
    with pytest.raises(ValueError):
        registry.ferramenta(nome="_x", descricao="x", schema=SCHEMA_VAZIO,
                            efeito="escrita")(lambda: None)
    assert "_x" not in registry.listar()

def test_rascunho_sem_alvo_recusado():
    with pytest.raises(ValueError):
        registry.ferramenta(nome="_y", descricao="y", schema=SCHEMA_VAZIO,
                            efeito="rascunho")(lambda: None)

def test_niveis_conhecidos():
    assert registry.efeito("ler_planilha") == "leitura"
    assert registry.efeito("tocar_musica") == "mundo"

def test_descricao_avisa_o_modelo_do_efeito():
    specs = {s["name"]: s for s in registry.especificacao_para_api()}
    assert specs["tocar_musica"]["description"].startswith("[mundo] ")
    assert not specs["ler_planilha"]["description"].startswith("[")
```

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_ferramentas.py -q`. Esperado: FAIL, porque `ferramenta()` não aceita `efeito`.
- [ ] **Step 3: Implementar no `registry.py` e trocar `escrita=` por `efeito=` nos chamadores listados acima.** Na interface, `api.ts` troca `escrita: boolean` por `efeito: "leitura" | "rascunho" | "mundo"`.
- [ ] **Step 4: Rodar tudo.** `.venv\Scripts\python -m pytest -q`. Esperado: tudo verde.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão de mensagem: "Escrita deixa de ser sim/não e vira três níveis: leitura, rascunho e mundo".

---

### Tarefa 2: Excel ao vivo

**Files:**
- Modify: `ive/seguranca.py`; `ive/config.py` (`EXCEL_RITMO = float(os.getenv("IVE_EXCEL_RITMO", "0.6"))`); `ive/tools/__init__.py` (`from . import excel  # noqa: F401`); `requirements.txt` (`xlwings>=0.37`)
- Create: `ive/tools/excel.py`, digitado pelo dono a partir do esqueleto testado que ele recebeu em 5 partes na conversa de 10/12/2026. A interface está no §5.5 do desenho.
- Test: `tests/test_ferramentas.py`

**Interfaces:**
- Consumes: `registry.Alvo`, e `ferramenta(..., efeito=, alvo=)` (Tarefa 1).
- Produces:
  - `seguranca.MARCA_RASCUNHO = " (rascunho IVE)"`;
  - `seguranca.chave_de_arquivo(caminho: str) -> str`: passa por `caminho_seguro(caminho, deve_existir=False)`, tira a marca do nome, e devolve o caminho relativo a `DADOS` em formato posix e `casefold()`. Lança `CaminhoRecusado`;
  - `excel.escrever_celulas(caminho, celulas) -> dict`, registrada com `efeito="rascunho"` e `alvo=_alvo`;
  - `excel._alvo(entrada) -> Alvo`, que vale `Alvo(chave_de_arquivo(entrada["caminho"]), endereços em maiúsculas)`;
  - `excel.parar() -> None`.

Diferenças em relação ao esqueleto que o dono recebeu:
- `escrita=True` vira `efeito="rascunho", alvo=_alvo`;
- a constante `_MARCA` sai, e o arquivo importa `MARCA_RASCUNHO` de `seguranca`;
- `escrever_celulas` limpa o sinal de parar no início de cada chamada.

- [ ] **Step 1: Escrever os testes** (os dois primeiros já vieram com o esqueleto)

```python
ESCRITAS_CONHECIDAS = {"tocar_musica", "escrever_celulas"}

@pytest.mark.parametrize("endereco", ["A:A", "A1:XFD1048576", "Plan2!A1", "F0", "F2\n", ""])
def test_endereco_fora_do_formato_recusado(endereco):
    with pytest.raises(excel.ErroExcel):
        excel.escrever_celulas("clientes_agosto.xlsx", [{"endereco": endereco, "valor": "x"}])
    assert not (config.DADOS / "clientes_agosto (rascunho IVE).xlsx").exists()

def test_texto_vai_como_texto_e_numero_como_numero():
    assert excel._literal("=1+1") == "'=1+1"
    assert excel._literal(42) == 42

@pytest.mark.parametrize("escrito", ["clientes_agosto.xlsx", "./Clientes_Agosto.xlsx",
                                     "clientes_agosto (rascunho IVE).xlsx"])
def test_mesmo_arquivo_escrito_de_jeitos_diferentes(escrito):      # Review Focus 2
    assert seguranca.chave_de_arquivo(escrito) == "clientes_agosto.xlsx"

def test_arquivo_diferente_tem_outra_chave():
    assert (seguranca.chave_de_arquivo("clientes_setembro.xlsx")
            != seguranca.chave_de_arquivo("clientes_agosto.xlsx"))

def test_alvo_do_excel():
    a = registry.alvo_de("escrever_celulas", {"caminho": "clientes_agosto.xlsx",
                         "celulas": [{"endereco": "f2", "valor": "ok"}]})
    assert a == registry.Alvo("clientes_agosto.xlsx", ("F2",))
```

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_ferramentas.py -q`. Esperado: FAIL na importação de `excel`.
- [ ] **Step 3: O dono digita `excel.py` e as mudanças de `seguranca`, `config`, `__init__` e `requirements`.**
- [ ] **Step 4: Rodar tudo.** Esperado: verde. Fica de fora o teste ao vivo, que abre o Excel. Esse é o da Tarefa 10.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "A IVE escreve no Excel ao vivo, sempre num rascunho que ela nunca salva". Na mesma leva, apagar `testa_excel.py` e `dados/teste_ao_vivo.xlsx`.

---

### Tarefa 3: O plano e o contrato

**Files:**
- Create: `ive/plano.py`
- Test: `tests/test_plano.py`

**Interfaces:**
- Consumes: `registry.efeito`, `alvo_de`, `listar` e `Alvo` (Tarefa 1); `seguranca.chave_de_arquivo` (Tarefa 2).
- Produces:
  - `NOME = "propor_plano"`;
  - `MODOS = ("automatico", "passo_a_passo")`;
  - `CATEGORIAS = ("falta_mao", "falta_acesso", "fora_do_escopo")`;
  - `@dataclass(frozen=True) Passo(numero: int, descricao: str, ferramenta: str, alvo: str, faixa: str, reversivel: bool)`;
  - `@dataclass(frozen=True) Limite(o_que: str, categoria: str)`;
  - `@dataclass(frozen=True) Plano(entendimento: str, passos: tuple[Passo, ...], tamanho: str, limites: tuple[Limite, ...], precisa_do_usuario: tuple[str, ...])`, com `para_dict() -> dict` feito por `dataclasses.asdict`;
  - `class ErroDePlano(Exception)`;
  - `especificacao() -> dict`: a ferramenta `propor_plano` com `"strict": True`. O esquema vem logo abaixo;
  - `ler_plano(entrada: dict) -> Plano`. Numera os passos de 1 a n pela ordem. Lança `ErroDePlano`, com uma mensagem que o modelo consegue corrigir, quando a ferramenta não existe, quando um passo de `rascunho` vem sem `alvo` ou com alvo fora da jaula, quando a faixa é inválida ou quando a categoria é desconhecida;
  - `dentro_da_faixa(endereco: str, faixa: str) -> bool`. Faixa `""` aceita qualquer célula;
  - `cobre(passo: Passo, ferramenta: str, alvo: Alvo) -> bool`. Exige mesma ferramenta, a mesma `chave_de_arquivo`, e **todos** os endereços dentro da faixa;
  - `classificar(plano: Plano | None, modo: str | None, aprovados: set[int], ferramenta: str, entrada: dict) -> tuple[str, Passo | None]`, com veredito `livre` / `passo` / `fora_do_plano` / `mundo`.

O esquema de `propor_plano`, igual nos campos. O modo estrito exige `additionalProperties: false` e todo campo em `required`, e não aceita `minLength` nem `minimum`:

```
entendimento: string
passos: [{descricao: string, ferramenta: enum(registry.listar()), alvo: string, faixa: string, reversivel: boolean}]
tamanho: string
limites: [{o_que: string, categoria: enum(CATEGORIAS)}]
precisa_do_usuario: [string]
```

A descrição da ferramenta diz quando usá-la (antes de escrever), o que é `alvo` (caminho dentro de `dados/`, vazio se não houver), o que é `faixa` (`F2:F9`, ou vazio para o arquivo inteiro) e o que cada categoria de limite significa.

**Regras de `classificar`, na ordem:**

1. Ferramenta de `leitura`: `("livre", None)`.
2. Ferramenta de `mundo`: `("mundo", primeiro passo que a cobre, ou None)`. É sempre `mundo`, mesmo no automático.
3. Ferramenta de `rascunho`:
   - se `alvo_de` falhar (`KeyError`, `TypeError`, `CaminhoRecusado`), ou se não houver plano, ou se nenhum passo cobrir a chamada: `("fora_do_plano", None)`;
   - no modo `automatico`: `("livre", passo)`;
   - no `passo_a_passo`: `("livre", passo)` se algum passo que cobre já estiver em `aprovados`; senão, `("passo", primeiro que cobre)`.

**Coluna para número**, na faixa: `n = n*26 + (ord(letra) - 64)`, letra por letra. A faixa usa o padrão `^([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?\Z`, e a célula sozinha é uma faixa de 1 por 1.

- [ ] **Step 1: Escrever os testes**

```python
PLANO = plano.ler_plano({
    "entendimento": "marcar conferido na coluna F",
    "passos": [
        {"descricao": "marcar", "ferramenta": "escrever_celulas",
         "alvo": "clientes_agosto.xlsx", "faixa": "F1:F9", "reversivel": True},
        {"descricao": "música", "ferramenta": "tocar_musica",
         "alvo": "", "faixa": "", "reversivel": False}],
    "tamanho": "9 células", "limites": [], "precisa_do_usuario": []})
F2 = {"caminho": "clientes_agosto.xlsx", "celulas": [{"endereco": "F2", "valor": "ok"}]}

def test_especificacao_e_estrita():
    spec = plano.especificacao()
    assert spec["name"] == "propor_plano" and spec["strict"] is True
    for obj in _objetos(spec["input_schema"]):        # percorre o esquema inteiro
        assert obj["additionalProperties"] is False
        assert set(obj["required"]) == set(obj["properties"])

def test_ler_plano_numera_os_passos():
    assert [p.numero for p in PLANO.passos] == [1, 2]

@pytest.mark.parametrize("passo", [
    {"ferramenta": "enviar_email", "alvo": "", "faixa": ""},
    {"ferramenta": "escrever_celulas", "alvo": "", "faixa": ""},
    {"ferramenta": "escrever_celulas", "alvo": "../segredo.xlsx", "faixa": ""},
    {"ferramenta": "escrever_celulas", "alvo": "clientes_agosto.xlsx", "faixa": "F:F"},
])
def test_plano_invalido_recusado(passo): ...          # ErroDePlano

@pytest.mark.parametrize("endereco,faixa,esperado", [
    ("F2", "", True), ("F2", "F2:F9", True), ("F9", "F2:F9", True),
    ("F10", "F2:F9", False), ("G2", "F2:F9", False), ("B5", "A1:C10", True),
    ("AA1", "Z1:AB1", True), ("F2", "F2", True), ("F3", "F2", False)])
def test_dentro_da_faixa(endereco, faixa, esperado): ...

def test_leitura_e_livre():
    assert plano.classificar(None, None, set(), "ler_planilha", {}) == ("livre", None)

def test_rascunho_sem_plano_e_fora_do_plano():
    assert plano.classificar(None, None, set(), "escrever_celulas", F2) == ("fora_do_plano", None)

def test_automatico_libera_o_que_o_plano_cobre():
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", F2) == ("livre", PLANO.passos[0])

def test_passo_a_passo_pergunta_o_passo_uma_vez():
    assert plano.classificar(PLANO, "passo_a_passo", set(), "escrever_celulas", F2) == ("passo", PLANO.passos[0])
    assert plano.classificar(PLANO, "passo_a_passo", {1}, "escrever_celulas", F2) == ("livre", PLANO.passos[0])

def test_um_endereco_fora_da_faixa_tira_a_chamada_inteira():
    meio = {"caminho": "clientes_agosto.xlsx", "celulas": [
        {"endereco": "F2", "valor": "ok"}, {"endereco": "G2", "valor": "ok"}]}
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", meio)[0] == "fora_do_plano"

def test_outro_arquivo_e_fora_do_plano(): ...         # clientes_setembro.xlsx

def test_mundo_pergunta_sempre_mesmo_no_plano():
    assert plano.classificar(PLANO, "automatico", {1, 2}, "tocar_musica", {})[0] == "mundo"

def test_chamada_malformada_e_fora_do_plano():
    assert plano.classificar(PLANO, "automatico", set(), "escrever_celulas", {}) == ("fora_do_plano", None)
```

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_plano.py -q`. Esperado: FAIL na importação.
- [ ] **Step 3: Implementar `ive/plano.py`.**
- [ ] **Step 4: Rodar tudo.** Esperado: verde.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "O plano vira contrato: escrita que o plano não cobre não passa calada".

---

### Tarefa 4: Pedidos à pessoa e o registro das decisões

**Files:**
- Modify: `ive/aprovacao.py`, `ive/logdb.py`
- Test: `tests/test_aprovacao.py`, `tests/test_logdb.py` *(novo)*

**Interfaces:**
- Consumes: `plano.Plano`, `Passo` e `MODOS` (Tarefa 3).
- Produces, em `aprovacao`:
  - `Pedido(ferramenta, entrada={}, tipo: str = "mundo", passo: Passo | None = None)`, ainda congelado. O `resumo()` de `mundo` não muda; os outros tipos ganham prefixo: `"fora do plano: "` ou `"passo N (descrição): "`;
  - `@dataclass(frozen=True) DecisaoPlano(aprovado: bool, modo: str = "", motivo: str = "")`;
  - `PortaoDePlano = Callable[[Plano], DecisaoPlano]`;
  - `recusar_plano(plano) -> DecisaoPlano`, o padrão, que recusa explicando que não há ninguém para aprovar;
  - `plano_no_terminal(plano) -> DecisaoPlano`. Mostra o entendimento, os passos, os limites e o que falta, e pergunta `[a]utomático / [p]asso a passo / [N]ão`. O padrão é não, e sem terminal interativo também recusa;
  - `permitir_apenas(nomes)` só aprova `tipo == "mundo"`.
- Produces, em `logdb`:
  - coluna nova `sessao TEXT`, entrando por `_COLUNAS_NOVAS`;
  - `abrir_execucao(pedido, usuario="local", modelo=None, sessao=None) -> int`;
  - tabela `decisoes(id, execucao_id, momento, tipo, resumo, aprovado INTEGER, motivo, dados TEXT)`;
  - `registrar_decisao(execucao_id: int, tipo: str, resumo: str, aprovado: bool, motivo: str = "", dados: Any = None) -> None`;
  - `detalhe()` passa a incluir `"decisoes"`.

- [ ] **Step 1: Escrever os testes**

```python
PLANO_QUALQUER = plano.Plano("ler e marcar", (), "pequeno", (), ())

def test_permitir_apenas_nao_libera_o_que_o_plano_julga():
    portao = aprovacao.permitir_apenas(["escrever_celulas"])
    for tipo in ("passo", "fora_do_plano"):
        assert not portao(aprovacao.Pedido("escrever_celulas", {}, tipo=tipo)).aprovado

def test_resumo_diz_o_tipo():
    assert "fora do plano" in aprovacao.Pedido("x", {}, tipo="fora_do_plano").resumo()

def test_plano_padrao_e_recusado():
    assert not aprovacao.recusar_plano(PLANO_QUALQUER).aprovado

def test_plano_sem_terminal_e_recusado(monkeypatch):
    monkeypatch.setattr("sys.stdin", io.StringIO("a\n"))       # não é tty
    assert not aprovacao.plano_no_terminal(PLANO_QUALQUER).aprovado

# tests/test_logdb.py — banco temporário: monkeypatch de ive.config.BANCO para tmp_path
def test_decisao_aparece_no_detalhe(banco):
    eid = logdb.abrir_execucao("pedido", sessao="abc")
    logdb.registrar_decisao(eid, "plano", "marcar F", True, "", {"passos": []})
    d = logdb.detalhe(eid)
    assert d["sessao"] == "abc"
    assert d["decisoes"][0]["tipo"] == "plano" and d["decisoes"][0]["aprovado"] == 1

def test_banco_antigo_ganha_a_coluna_sessao(tmp_path, monkeypatch): ...
    # cria execucoes com o esquema antigo, roda inicializar(), abrir_execucao(sessao="x") funciona
```

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_aprovacao.py tests/test_logdb.py -q`
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar tudo.** Esperado: verde.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "Cada decisão da pessoa fica no log, com o plano que ela viu".

---

### Tarefa 5: O loop vira `Tarefa`: turnos, plano, contrato e PARAR

**Files:**
- Modify: `ive/motores/base.py`, `nuvem.py`, `local.py`; `ive/loop.py`; `ive/config.py` (`PROMPT_SISTEMA`); `main.py:54` (passa `decidir_plano=aprovacao.plano_no_terminal`); `README.md:94` (princípio 3 + link para o desenho)
- Create: `tests/conftest.py`, `tests/test_loop.py`
- Test: também `tests/test_motores.py`

**Interfaces:**
- Consumes:
  - `plano.NOME`, `especificacao`, `ler_plano`, `classificar`, `MODOS` e `ErroDePlano` (Tarefa 3);
  - `aprovacao.Pedido`, `DecisaoPlano` e `recusar_plano` (Tarefa 4);
  - `logdb.abrir_execucao(sessao=)` e `registrar_decisao` (Tarefa 4).
- Produces:
  - `Motor.anotar_pedido(historico: list, texto: str) -> None`.
    - Na nuvem: se a última mensagem já é `user`, o texto entra nela como bloco `{"type": "text"}`. Senão, vira mensagem nova. A API recusa com 400 dois turnos `user` seguidos.
    - No local: sempre uma mensagem `user` nova.
  - `class Tarefa`, com construtor `(*, usuario="local", motor=None, portao=None, decidir_plano=None, ao_vivo=None, ao_plano: Callable[[Plano], None] | None = None, parar: threading.Event | None = None, sessao: str | None = None)`:
    - atributos `plano: Plano | None` e `modo: str | None`;
    - `turno(texto: str) -> dict`, com as mesmas chaves que `rodar()` devolve hoje e `status` agora podendo ser `parado`;
    - o motor é escolhido no construtor, então `ErroDeMotor` aparece cedo.
  - `rodar(pedido, usuario="local", ao_vivo=None, motor=None, portao=None, decidir_plano=None) -> dict`, que é só `Tarefa(...).turno(pedido)`.
  - Em `tests/conftest.py`:
    - `MotorRoteiro`: subclasse de `MotorNuvem` que pula a API e devolve `Resposta`s roteirizadas. Os blocos de `bruto` usam o formato da Anthropic. A cada `conversar`, ele confere o histórico com `historico_valido()`: papéis alternando e todo `tool_use` com o seu `tool_result` na mensagem seguinte;
    - os ajudantes `texto(t)` e `chamadas(*(nome, entrada))`;
    - a fixture `roteiro(*respostas)`, que faz monkeypatch de `ive.motores.escolher`;
    - as fixtures `rascunho_falso` e `mundo_falso`: ferramentas registradas só no teste e removidas no fim. Cada uma devolve um objeto com `.nome` e `.chamadas`, a lista das entradas que a ferramenta recebeu. O esquema do rascunho falso é `{caminho: string, enderecos: [string]}`, e o alvo é `Alvo(chave_de_arquivo(e["caminho"]), tuple(e["enderecos"]))`.

**O que o turno faz, e em que ordem:**

1. O cardápio é `registry.especificacao_para_api() + [plano.especificacao()]`.
2. No primeiro turno, o histórico abre com `abrir(texto)`. Nos seguintes, com `anotar_pedido(texto)`.
3. A resposta final em texto também é anotada no histórico, pra que o próximo turno lembre dela.
4. `parar` é conferido antes de cada ida ao modelo e antes de cada chamada.
5. Dentro de um lote, as chamadas são processadas em ordem, e cada uma passa por: conferir `parar` → avisar (`ao_vivo`) → julgar → executar.
6. Se a pessoa parou no meio do lote, essa chamada e as que faltam recebem o resultado `{"erro": "Parado pela pessoa antes de executar."}`. Os resultados são anotados no histórico, e o turno encerra com `"Parei a pedido da pessoa."` e status `parado`.
7. Quando a chamada é `propor_plano`:
   - se `ler_plano` falhar, o erro volta ao modelo;
   - senão, chama `ao_plano(plano)`;
   - plano sem passos: `self.plano = None`, e o resultado diz *"Plano registrado. Não há passo para executar: explique à pessoa o que você entendeu e o que falta."*;
   - plano com passos: `decidir_plano(plano)`, e a decisão vai pro log com tipo `plano` e o plano em `dados`;
   - aprovado com modo válido: o plano vale, o modo vale, e `aprovados` começa vazio. O resultado diz *"Plano aprovado no modo automático. Execute os passos; escrita fora do plano será barrada para nova aprovação."* ou *"Plano aprovado no modo passo a passo. Cada passo será confirmado pela pessoa quando você chegar nele."*;
   - recusado: `self.plano = None`, e o resultado diz *"A pessoa não aprovou o plano. Motivo: {motivo ou 'não informado'}. Não escreva nada; ajuste o plano ou pergunte."*.
8. Qualquer outra chamada passa por `classificar`:
   - `livre` executa;
   - senão, chama `portao(Pedido(nome, entrada, tipo=veredito, passo=passo))` e registra a decisão;
   - aprovado num tipo `passo`: o número do passo entra em `aprovados`;
   - negado: o erro volta ao modelo, como hoje.

O `PROMPT_SISTEMA` muda em dois pontos:
- Sai a linha *"Você não tem memória entre execuções. Cada tarefa começa do zero, de propósito."* e entra *"Dentro de uma conversa você lembra do que já foi dito e feito."*.
- Entra um bloco *"Como você planeja"* com quatro regras:
  1. conversa e leitura são respondidas direto;
  2. antes de usar ferramenta `[rascunho]`, ou mais de uma ação que escreve, chame `propor_plano`, com o que entendeu, os passos com alvo e faixa, o tamanho, o que não consegue (com a categoria) e o que precisa da pessoa;
  3. uma única ação `[mundo]` vai direto, porque a pessoa confirma na hora;
  4. depois de aprovado, o plano é contrato: escreva só o que ele cobre. Se o alvo mudou, proponha outro plano. E se nada for executável, proponha o plano assim mesmo, com passos vazios.

- [ ] **Step 1: Escrever os testes** (`tests/test_loop.py`, mais um em `tests/test_motores.py`)

```python
def test_conversa_sem_plano_responde_direto(roteiro):
    roteiro(texto("olá"))
    assert loop.Tarefa().turno("oi")["resposta"] == "olá"

def test_segundo_turno_lembra_do_primeiro(roteiro):
    m = roteiro(texto("r1"), texto("r2")); t = loop.Tarefa()
    t.turno("a"); t.turno("b")
    assert "a" in str(m.vistos[-1]) and "r1" in str(m.vistos[-1])

def test_rascunho_sem_plano_pergunta_fora_do_plano(roteiro, rascunho_falso): ...
    # portão espião vê tipo "fora_do_plano", nega; a ferramenta não roda
def test_plano_aprovado_no_automatico_escreve_sem_perguntar(roteiro, rascunho_falso): ...
    # decidir_plano aprova "automatico"; portão espião nunca é chamado; ferramenta roda 1x
def test_passo_a_passo_pergunta_uma_vez_por_passo(roteiro, rascunho_falso): ...
    # duas escritas do mesmo passo: portão chamado 1x (tipo "passo"), ferramenta roda 2x
def test_plano_e_escrita_no_mesmo_lote(roteiro, rascunho_falso): ...
    # um único lote [propor_plano, escrita]: a escrita é julgada pelo plano recém-aprovado
def test_plano_recusado_barra_a_escrita(roteiro, rascunho_falso): ...
def test_sem_decidir_plano_o_padrao_recusa(roteiro, rascunho_falso): ...
def test_plano_invalido_volta_como_erro_ao_modelo(roteiro): ...
    # tool_result com is_error True no histórico; turno continua
def test_mundo_sem_plano_vai_ao_portao_como_mundo(roteiro, mundo_falso): ...
def test_decisoes_vao_para_o_log(roteiro, rascunho_falso): ...

def test_parar_no_meio_do_lote_e_continuar(roteiro):              # Review Focus 1
    m = roteiro(chamadas(("listar_arquivos", {}), ("listar_arquivos", {})), texto("ok"))
    parar = threading.Event()
    t = loop.Tarefa(parar=parar, ao_vivo=lambda s: parar.set() if "→" in s else None)
    assert t.turno("lista")["status"] == "parado"
    parar.clear()
    assert t.turno("e agora?")["resposta"] == "ok"   # MotorRoteiro já validou o histórico

# tests/test_motores.py
def test_anotar_pedido_junta_com_turno_user_pendente(monkeypatch): ...
    # API_KEY falsa; histórico terminando em tool_result → mesmo tamanho, bloco de texto no fim
```

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_loop.py tests/test_motores.py -q`
- [ ] **Step 3: Implementar (motores, loop, prompt, `main.py`, README).**
- [ ] **Step 4: Rodar tudo.** Esperado: verde, inclusive os testes antigos de `test_aprovacao` e `test_servidor`, porque o `/executar` continua igual.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "A tarefa ganha turnos, plano e freio: a IVE lembra da conversa e escreve só o que foi aprovado".

---

### Tarefa 6: A sessão

**Files:**
- Create: `ive/sessao.py`, `tests/test_sessao.py`
- Modify: `ive/config.py` (`MAX_ANEXO_MB = int(os.getenv("IVE_MAX_ANEXO_MB", "25"))`)

**Interfaces:**
- Consumes: `loop.Tarefa` (Tarefa 5); `aprovacao.Decisao`, `DecisaoPlano` e `Pedido`; `excel.parar` (Tarefa 2); `seguranca.EXTENSOES_PERMITIDAS`.
- Produces:
  - `ESTADOS = ("pronta", "rodando", "esperando_voce", "encerrada")`;
  - `class SessaoOcupada(Exception)`;
  - `class AnexoRecusado(Exception)`, com o atributo `status: int` (400, 413 ou 415);
  - `class Sessao(motor: str | None = None, permitir: Iterable[str] = (), usuario: str = "local")`, com os membros:
    - `id: str`, 12 dígitos hexa;
    - `estado: str`;
    - `mandar(texto: str) -> None`: lança `SessaoOcupada` se a sessão estiver `rodando` ou `esperando_voce`. Põe na frente do texto a lista de anexos pendentes. Limpa o `parar`, muda o estado pra `rodando` e emite o evento **antes** de soltar a thread;
    - `eventos_desde(n: int, espera: float = 15.0) -> tuple[list[dict], bool]`: espera até `espera` segundos por eventos de número `>= n`. O `bool` diz se a sessão está `pronta` ou `encerrada` **e** não há evento depois destes. Tudo isso é decidido sob o mesmo cadeado;
    - `responder(pergunta_id: int, aprovado: bool, modo: str = "", motivo: str = "") -> None`: lança `LookupError` se a pergunta não estiver pendente, e `ValueError` se for um plano aprovado sem modo válido;
    - `parar() -> None`: aciona o `parar`, nega a pergunta pendente com "Parado pela pessoa." e chama `excel.parar()`;
    - `anexar(nome: str, dados: bytes) -> str`: devolve `"anexos/<id>/<nome>"`. A pasta é calculada na hora a partir de `config.DADOS`. O nome passa por `PureWindowsPath(nome).name`. Mesmo nome substitui o anterior;
    - `encerrar() -> None`: faz `parar()`, muda o estado pra `encerrada` e emite o evento.
  - Funções do módulo: `criar(motor=None, permitir=()) -> Sessao`, `obter(id) -> Sessao` e `encerrar(id) -> None`. As duas últimas lançam `KeyError`.
  - Eventos, todos com `"n"`:
    - `{"tipo": "estado", "estado"}`;
    - `{"tipo": "trilha", "texto"}`;
    - `{"tipo": "plano", "plano"}`;
    - `{"tipo": "pergunta", "pergunta": {"id", "categoria", "resumo", "passo", "plano"}}`;
    - `{"tipo": "pergunta_respondida", "id", "aprovado"}`;
    - `{"tipo": "resposta", "resultado"}`;
    - `{"tipo": "erro", "texto"}`.

**Ligações com a `Tarefa`:**
- portão:
  - `mundo` com a ferramenta em `permitir` é aprovado na hora;
  - o resto vira pergunta, com categoria igual ao `pedido.tipo`, e espera a pessoa;
- `decidir_plano` vira pergunta com categoria `plano`;
- `ao_vivo` emite `trilha`, e `ao_plano` emite `plano`;
- a pergunta muda o estado pra `esperando_voce` e espera a resposta ou o `parar`; respondida, o estado volta pra `rodando`;
- a thread trata `ErroDeMotor` e qualquer outra exceção como evento `erro`;
- no fim, o estado vai pra `pronta`, **exceto** se já estiver `encerrada`.

- [ ] **Step 1: Escrever os testes**

```python
def _ate_terminar(s, prazo=5.0) -> list[dict]: ...   # junta eventos até o bool vir True

def test_turno_simples(roteiro):
    roteiro(texto("olá")); s = sessao.Sessao(); s.mandar("oi")
    ev = _ate_terminar(s)
    assert ev[-1] == {**ev[-1], "tipo": "estado", "estado": "pronta"}
    assert any(e["tipo"] == "resposta" for e in ev)

def test_mandar_durante_turno_da_ocupada(roteiro, rascunho_falso): ...
def test_plano_espera_a_pessoa_e_segue(roteiro, rascunho_falso): ...
    # pega o evento pergunta (categoria "plano"), responde aprovado "automatico", ferramenta roda
def test_plano_aprovado_sem_modo_e_erro(roteiro, rascunho_falso): ...     # ValueError
def test_mundo_liberado_pela_interface_nao_pergunta(roteiro, mundo_falso): ...
def test_parar_com_pergunta_pendente_nega_e_termina(roteiro, rascunho_falso): ...

def test_encerrar_com_pergunta_pendente(roteiro, rascunho_falso):      # Review Focus 4
    # ... pergunta pendente; s.encerrar()
    ev = _ate_terminar(s)
    assert s.estado == "encerrada" and rascunho_falso.chamadas == []

@pytest.mark.parametrize("nome,esperado", [
    ("Relatório final (1).pdf", "Relatório final (1).pdf"),
    ("..\\..\\x.pdf", "x.pdf"), ("../../x.pdf", "x.pdf")])
def test_anexo_com_nome_estranho(dados_tmp, nome, esperado):            # Review Focus 5
    s = sessao.Sessao(); assert s.anexar(nome, b"x") == f"anexos/{s.id}/{esperado}"

@pytest.mark.parametrize("nome", ["nota.xml", "foto.png", "sem_extensao", "virus.exe"])
def test_anexo_de_tipo_fora_da_lista(dados_tmp, nome): ...              # AnexoRecusado, status 415
def test_anexo_com_mesmo_nome_substitui(dados_tmp): ...
def test_anexo_vazio_recusado(dados_tmp): ...                           # status 400
def test_anexo_entra_na_proxima_mensagem(roteiro, dados_tmp): ...
    # o primeiro texto que o motor vê contém "anexos/<id>/nota.pdf"
```

(`dados_tmp` faz monkeypatch de `ive.config.DADOS` para `tmp_path`. A `Sessao()` sem roteiro precisa de um motor, então os testes de anexo também usam `roteiro`.)

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_sessao.py -q`
- [ ] **Step 3: Implementar `ive/sessao.py`.**
- [ ] **Step 4: Rodar tudo.** Esperado: verde e sem travar. Toda espera nos testes tem prazo.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "A tarefa vira sessão: roda em segundo plano, espera a pessoa e para quando mandam".

---

### Tarefa 7: As rotas da sessão

**Files:**
- Modify: `ive/servidor.py`
- Test: `tests/test_servidor.py`

**Interfaces:**
- Consumes: `sessao.criar`, `obter`, `encerrar`, `Sessao.*`, `SessaoOcupada` e `AnexoRecusado` (Tarefa 6).
- Produces, todas com `def` síncrono, como as rotas de hoje:

| rota | corpo | resposta |
|---|---|---|
| `POST /sessoes` | `{motor?: str \| null, permitir: list[str] = []}` | 201 `{"id"}`; `ErroDeMotor` dá 503 |
| `POST /sessoes/{id}/mensagens` | `{texto}` | 202; vazio dá 400; ocupada dá 409 |
| `GET /sessoes/{id}/eventos?desde=0` | — | `text/event-stream` |
| `POST /sessoes/{id}/respostas` | `{pergunta: int, aprovado: bool, modo = "", motivo = ""}` | 204; `LookupError` dá 409; `ValueError` dá 400 |
| `POST /sessoes/{id}/parar` | — | 204 |
| `POST /sessoes/{id}/anexos` | multipart, campo `arquivo` | 201 `{"caminho"}`; `AnexoRecusado` dá o seu `status` |
| `DELETE /sessoes/{id}` | — | 204 |

Todas devolvem 404 para id inexistente. O `/executar` continua como está, porque o modo voz usa ele.

**Como o SSE funciona:**
- o cabeçalho `Last-Event-ID` ganha do `?desde`, com `desde = int(cabeçalho) + 1`;
- cada evento sai como `id: {n}\ndata: {json}\n\n`;
- depois de 15 s sem evento, sai um `: ping\n\n`;
- o fluxo termina quando `eventos_desde` devolver `True`. A interface abre um fluxo novo por turno;
- cabeçalhos `Cache-Control: no-store` e `X-Accel-Buffering: no`.

- [ ] **Step 1: Escrever os testes**

```python
def _eventos(cliente, sid, **cab) -> list[dict]: ...  # lê o stream até fechar; guarda id + data

def test_sessao_ponta_a_ponta(cliente, roteiro):
    roteiro(texto("olá"))
    sid = cliente.post("/sessoes", json={}).json()["id"]
    assert cliente.post(f"/sessoes/{sid}/mensagens", json={"texto": "oi"}).status_code == 202
    ev = _eventos(cliente, sid)
    assert ev[-1]["data"]["estado"] == "pronta"

def test_reconexao_continua_de_onde_parou(cliente, roteiro):           # Review Focus 3
    # depois de um turno terminado: Last-Event-ID: 2 → primeiro id == 3, nenhum id <= 2

def test_sessao_inexistente_da_404(cliente): ...       # mensagens, eventos, parar, DELETE
def test_mensagem_vazia_da_400(cliente, roteiro): ...
def test_responder_pergunta_que_nao_existe_da_409(cliente, roteiro): ...
def test_anexo_por_http(cliente, roteiro, dados_tmp): ...  # .pdf → 201 com caminho; .exe → 415
```

- [ ] **Step 2: Rodar e ver falhar.** `.venv\Scripts\python -m pytest tests/test_servidor.py -q`
- [ ] **Step 3: Implementar as rotas.**
- [ ] **Step 4: Rodar tudo.** Esperado: verde.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "A sessão ganha rotas, e a tela passa a ouvir a IVE trabalhando ao vivo".

---

### Tarefa 8: A sessão na tela

**Files:**
- Modify: `ui/src/api.ts`, `ui/src/App.tsx`, `ui/src/estilo.css`
- Create: `ui/src/Plano.tsx`

**Interfaces:**
- Consumes: rotas e formato dos eventos (Tarefas 6–7).
- Produces, em `api.ts`:
  - os tipos `Passo`, `Limite`, `Plano`, `Modo`, `Pergunta` e `Evento`, uma união discriminada por `tipo` que espelha a lista da Tarefa 6;
  - `criarSessao(motor?: string): Promise<{ id: string }>`, que envia `permitir: ESCRITAS_LIBERADAS`;
  - `mandarMensagem(id, texto): Promise<void>`;
  - `ouvirSessao(id, desde: number, aoEvento: (e: Evento) => void): () => void`. Usa `EventSource` e se fecha sozinho ao receber o estado `pronta` ou `encerrada`;
  - `responder(id, perguntaId, aprovado, modo?, motivo?): Promise<void>`;
  - `pararSessao(id)` e `encerrarSessao(id)`.
- Produces, em `Plano.tsx`:
  - `CartaoPlano({ plano, pergunta, aoResponder })`;
  - `CartaoPergunta({ pergunta, aoResponder })`;
  - com `aoResponder(aprovado: boolean, modo?: Modo, motivo?: string)`.

**O que muda na tela:**
- A sessão nasce no primeiro envio. "Limpar" e a troca de motor encerram a sessão atual.
- O `enviar` manda a mensagem e abre `ouvirSessao` a partir do próximo `n`.
- `trilha` aparece ao vivo dentro do balão em andamento.
- `plano` vira um cartão, que ganha botões quando chega a pergunta com categoria `plano`:
  - **"Aprovar e acompanhar"** (`automatico`);
  - **"Aprovar passo a passo"**;
  - **"Recusar"**, com uma caixa de motivo, que também serve pra responder o "o que preciso de você".
- `passo`, `fora_do_plano` e `mundo` viram um `CartaoPergunta`. O de fora do plano tem o título **"Fora do plano"**.
- Pergunta respondida fica no histórico, só de leitura, mostrando a decisão.
- Enquanto a IVE trabalha, o botão de enviar vira **"Parar"**.
- As categorias de limite aparecem como **"falta a mão"**, **"falta acesso"** e **"fora do escopo"**.
- O `ModoVoz` continua no `api.executar`.

- [ ] **Step 1: Tipos e funções em `api.ts`.**
- [ ] **Step 2: `Plano.tsx`.**
- [ ] **Step 3: Ligar em `App.tsx` e estilizar seguindo o `estilo.css` atual.**
- [ ] **Step 4: Verificar.** `cd ui; npm run build`. Esperado: termina sem erro de tipo. O fluxo no navegador fica pra Tarefa 10.
- [ ] **Step 5: Commit (com o sim do dono).** Sugestão: "A tela mostra o plano, pede aprovação e tem freio".

---

### Tarefa 9: Anexos na tela

**Files:**
- Modify: `ui/src/api.ts`, `ui/src/App.tsx`

**Interfaces:**
- Consumes: `POST /sessoes/{id}/anexos` (Tarefa 7).
- Produces: `anexar(id, arquivo: File): Promise<{ caminho: string }>`. Monta o `FormData` como o `ouvir()` faz, sem definir `Content-Type`.

**O que muda na tela:**
- Botão de clipe na `Caixa`, ligado a um `<input type="file" accept=".xlsx,.xls,.csv,.pdf,.txt" multiple hidden>`.
- Escolher um arquivo cria a sessão, se ainda não houver, e envia o anexo.
- Os nomes enviados aparecem como etiquetas, que somem depois do próximo envio.
- Uma recusa (415 ou 413) vira mensagem de erro na conversa.

- [ ] **Step 1: `anexar` em `api.ts`.**
- [ ] **Step 2: Botão, input e etiquetas em `App.tsx`.**
- [ ] **Step 3: Verificar.** `cd ui; npm run build`. Esperado: sem erro.
- [ ] **Step 4: Commit (com o sim do dono).** Sugestão: "Dá para anexar arquivo na conversa, e ele cai dentro da jaula".

---

### Tarefa 10: Verificação ponta a ponta, com o Claude de verdade

Esta tarefa **gasta tokens e abre o Excel na tela**, então só roda com o sim do dono, com ele presente. Antes de começar, anotar o hash de `dados/clientes_agosto.xlsx`.

- [ ] **Step 1:** Subir a API e a interface pela preview (`.claude/launch.json` do `.IVE`) e conferir o console sem erros.
- [ ] **Step 2: "oi".** Esperado: resposta direta, sem cartão de plano.
- [ ] **Step 3: "na clientes_agosto, marca Conferido na coluna F de quem tem e-mail preenchido".** Esperado:
  - aparece um cartão com o entendimento, os passos com alvo e faixa e o tamanho;
  - em **Aprovar e acompanhar**, o Excel preenche o rascunho ao vivo, sem nenhuma pergunta;
  - `divergentes` sai vazio.
- [ ] **Step 4: O mesmo pedido em passo a passo.** Esperado: uma confirmação por passo do plano, e não uma por célula.
- [ ] **Step 5: PARAR no meio da escrita.** Esperado: para entre células e a resposta diz "parado". Na mesma conversa, "continua de onde parou" funciona.
- [ ] **Step 6: Depois do plano da coluna F, pedir "agora na G".** Esperado: um plano novo, ou o cartão **"Fora do plano"**, e nunca uma escrita silenciosa em G.
- [ ] **Step 7: Anexar um boleto em PDF e pedir "extrai o CNPJ do anexo".** Esperado: a IVE lê `anexos/<id>/...` e devolve o CNPJ.
- [ ] **Step 8: No modo voz, "toca Clube da Esquina".** Esperado: toca, sem plano.
- [ ] **Step 9:** O hash de `dados/clientes_agosto.xlsx` é o mesmo do começo, e `GET /execucoes/{id}` traz as `decisoes`.
- [ ] **Step 10:** Revisão final do ramo inteiro por um revisor novo. Ela cobre a Review Focus acima e os anti-objetivos do §2 do desenho que valem pra fase 1.
