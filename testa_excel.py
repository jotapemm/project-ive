import shutil
import time

import xlwings as xw

# Nunca na original: automação que escreve começa sempre numa cópia
shutil.copy(r"dados\clientes_agosto.xlsx", r"dados\teste_ao_vivo.xlsx")

livro = xw.Book(r"dados\teste_ao_vivo.xlsx")    # abre o Excel na sua frente
livro.api.AutoSaveOn = False    # sem isso não existe rascunho, e o Excel salva sozinho
aba = livro.sheets[0]
aba.range("F1").value = "Conferido"

for linha in range(2, 10):
    celula = aba.range(f"F{linha}")
    celula.select()     # leva o seu olho até onde a coisa vai acontecer
    time.sleep(0.6)     # o modo "acompanhar"; troque por 0 e vira robô
    celula.value = "ok"