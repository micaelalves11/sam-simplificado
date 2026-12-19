# Abas da planilha "Banco de Dados - SAM"

Os nomes das colunas (primeira linha) precisam ser exatamente estes.

| Aba | Colunas / conteúdo |
|---|---|
| `ID Usuários` | nome, login_sam, senha_sam, id_instrutor, cargo, acesso |
| `Permissões` | email, enviar_sam, simular_envio, alterar_data, lista_presença (caixas de seleção) |
| `Congregações` | nome_original (igual ao do SAM), nome_exibido (como aparece no app) |
| `ID Métodos`, `ID Fases MSA`, `ID Escalas` | listas de códigos usadas nos formulários |
| `Alunos Método`, `Alunos MSA` | preenchidas pela sincronização com o SAM |
| `Registros` | criada e preenchida pelo app (aulas e lições lançadas) |

## Permissões

- `enviar_sam`: mostra o botão **Registrar no SAM**.
- `simular_envio`: mostra o botão **Simular Teste**.
- `alterar_data`: mostra **Alterar data** (data geral da aula, em Envios Pendentes).
- `lista_presença`: reservada.
- E-mail que não está na aba não tem nenhuma dessas funções.

## Menu "Organizar"

`Organizar > Reorganizar planilha` ordena Alunos Método, Alunos MSA e ID Usuários.
