"""
O crachá: quem pode falar com o servidor da IVE.

O servidor não tem login, e escutar só em 127.0.0.1 protege da rede, mas não
do próprio PC: qualquer programa aberto conseguiria pedir coisas à IVE. O
aplicativo de Windows sorteia um código a cada abertura, entrega ao servidor
pela variável IVE_CRACHA e mostra esse código em todo pedido.

Sem a variável, como no desenvolvimento com o navegador, nada muda.

É uma camada ASGI pura, e não um BaseHTTPMiddleware: aquele passa a resposta
por dentro de outra tarefa, o que atrapalha o /eventos, que fica aberto o
turno inteiro.
"""

import hmac

from starlette.responses import JSONResponse

from . import config

CABECALHO = b"x-ive-cracha"  # o ASGI entrega os nomes em minúsculas
RECUSA = "Este servidor só atende o aplicativo da iVE."


class Cracha:
    def __init__(self, app) -> None:
        self._app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "lifespan" or self._confere(scope):
            await self._app(scope, receive, send)
            return
        await JSONResponse({"detail": RECUSA}, status_code=401)(scope, receive, send)

    @staticmethod
    def _confere(scope) -> bool:
        esperado = config.CRACHA.encode()
        if not esperado:
            return True
        mostrado = dict(scope["headers"]).get(CABECALHO, b"")
        # compare_digest demora o mesmo tanto acertando ou errando: o tempo
        # da resposta não conta quantas letras do código estavam certas.
        return hmac.compare_digest(mostrado, esperado)
