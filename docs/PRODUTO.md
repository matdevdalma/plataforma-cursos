# Como isso vira produto

## Para quem
Criador de conteúdo do Instagram com um curso pronto (receitas, treino, maquiagem, finanças...)
que hoje vende pela Hotmart ou Kiwify e paga de 9,9% a 10% + taxa fixa por venda. Ou que nem
vende ainda, porque acha a montagem complicada.

## Modelo: uma cópia por criador (single-tenant)
Cada cliente tem o próprio deploy, banco, domínio, cores e textos (tabela `config`). Vantagens:
- os dados de um criador nunca se misturam com os de outro;
- se um cliente cresce muito, só o servidor dele sobe de plano;
- dá para entregar o código ao cliente se ele quiser sair (argumento de venda).

Subir um cliente novo:
1. criar o banco no Neon;
2. criar o serviço no Render pelo `render.yaml`;
3. rodar `npm run admin:novo` com o e-mail dele;
4. ele entra, troca a senha e monta o curso no painel.

## Custos por cliente (estimativa dez/2026)
| Item | Custo |
| ---- | ----- |
| Render Starter (não dorme) | ~US$ 7/mês |
| Neon (banco) | grátis até 0,5 GB |
| Cloudflare R2 (vídeos, fase 2) | grátis até 10 GB, sem custo de tráfego |
| Brevo (e-mails) | grátis até 300/dia |
| Mercado Pago (fase 4) | só a taxa por venda (~4–5% cartão, ~1% Pix) |
| Domínio .com.br | ~R$ 40/ano |

## O que cobrar (ideia)
- implantação (montar, subir o curso, identidade visual): valor único;
- mensalidade que cobre servidor + manutenção, bem abaixo dos 10% da Hotmart para quem já vende
  razoavelmente.

## Limites honestos
- Não é possível bloquear gravação de tela no navegador. A plataforma dificulta o download,
  impede o compartilhamento de conta e marca o vídeo com os dados do aluno.
- O criador precisa gravar e editar os vídeos; a plataforma não faz isso.
