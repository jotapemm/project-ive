"""
O servidor do jeito que o aplicativo de Windows liga:

    python -m ive.app

Três diferenças para o `uvicorn ive.servidor:app` do desenvolvimento:

  porta     o Windows escolhe uma livre, e ela sai no stdout como
            IVE_PORTA=12345. O socket já nasce preso aqui: entre escolher a
            porta e usá-la, nenhum outro programa consegue tomá-la.
  crachá    vem pela variável IVE_CRACHA (ver ive/cracha.py). Pela linha de
            comando não: a lista de processos do Windows mostra a linha.
  saída     quando o stdin fecha, o servidor encerra. O app segura a outra
            ponta, e o Windows a fecha quando o app morre, de qualquer jeito
            que ele morra. É o que impede um Python órfão.
"""

import os

# O numpy reserva uns 30 MB por thread de conta, numa para cada núcleo, e
# ninguém aqui faz conta de matriz: são planilhas. Tem que vir antes dele.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import socket
import threading

import uvicorn

# Uma conversa aberta segura a conexão do /eventos. Passado este tempo, ela
# não impede mais a saída.
ESPERA_SAIDA = 3


def _cano_do_pai() -> int:
    """
    Uma cópia do stdin, só para a vigia. O stdin do processo vira o vazio.

    Ler dele direto trava a iVE: no Windows, carregar uma DLL que traz o próprio
    C (o scipy do porteiro, por exemplo) pergunta o tipo do stdin, e a pergunta
    espera a leitura que está parada ali. Que só termina quando o app fecha.
    """
    cano = os.dup(0)
    vazio = os.open(os.devnull, os.O_RDONLY)
    os.dup2(vazio, 0)
    os.close(vazio)
    return cano


def _sair_com_o_pai(servidor: uvicorn.Server, cano: int) -> None:
    try:
        while os.read(cano, 1024):
            pass
    except OSError:
        pass
    servidor.should_exit = True
    # Se algo segurar a saída (um modelo pensando), não espera para sempre.
    threading.Timer(ESPERA_SAIDA + 2, os._exit, args=(0,)).start()


def main() -> None:
    from .servidor import app

    tomada = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    tomada.bind(("127.0.0.1", 0))

    servidor = uvicorn.Server(uvicorn.Config(
        app, access_log=False, timeout_graceful_shutdown=ESPERA_SAIDA))
    threading.Thread(target=_sair_com_o_pai, args=(servidor, _cano_do_pai()), daemon=True).start()

    print(f"IVE_PORTA={tomada.getsockname()[1]}", flush=True)
    servidor.run(sockets=[tomada])
    os._exit(0)  # uma thread de turno ainda viva não segura o processo


if __name__ == "__main__":
    main()
