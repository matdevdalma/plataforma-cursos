/**
 * TESTE DE PONTA A PONTA: abre um navegador de verdade e faz o que o aluno e o criador fazem.
 * Precisa da API (banco em memória com a demo) e do site rodando: `npm run dev` na raiz.
 *
 *   node web/e2e/fluxo.mjs                               (Chromium do Playwright)
 *   CANAL=msedge FOTOS=pasta node web/e2e/fluxo.mjs      (Edge instalado + fotos das telas)
 */
import { chromium } from 'playwright';

const URL = process.env.URL_SITE ?? 'http://localhost:5173';
const FOTOS = process.env.FOTOS;
const erros = [];
const navegador = await chromium.launch({ channel: process.env.CANAL || undefined });

async function abrir(largura, altura, celular = false) {
  const ctx = await navegador.newContext({
    viewport: { width: largura, height: altura }, isMobile: celular, hasTouch: celular, deviceScaleFactor: celular ? 2 : 1,
  });
  const p = await ctx.newPage();
  // 401/403 são respostas esperadas (visitante sem login, aula bloqueada): não contam como erro.
  p.on('console', (m) => m.type() === 'error' && !/40[13]/.test(m.text()) && erros.push(`[console] ${m.text()}`));
  p.on('pageerror', (e) => erros.push(`[erro] ${e.message}`));
  return p;
}
const foto = async (p, nome, inteira = false) => {
  if (!FOTOS) return;
  if (inteira) {
    // rola até o fim para os elementos "revelar" aparecerem, e volta ao topo
    await p.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
  }
  await p.waitForTimeout(900); // espera as animações de entrada
  await p.screenshot({ path: `${FOTOS}/${nome}.png`, fullPage: inteira });
};
const ok = (t) => console.log('✓', t);
const entrar = async (p, email, senha) => {
  await p.goto(`${URL}/#/entrar`);
  await p.getByLabel('E-mail').fill(email);
  await p.getByLabel('Senha', { exact: true }).fill(senha);
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await p.getByRole('heading', { name: /Olá/ }).waitFor();
};
const sair = async (p) => {
  await p.getByRole('button', { name: 'Sair', exact: true }).click();
  await p.getByRole('heading', { name: 'Entrar' }).waitFor();
};

// =============================================================== PC
const p = await abrir(1440, 900);
await p.goto(URL);
await p.getByLabel('E-mail').fill('aluna@demo.local');
await p.getByLabel('Senha', { exact: true }).fill('senha-errada-123');
await p.getByRole('button', { name: 'Entrar', exact: true }).click();
await p.getByText('E-mail ou senha incorretos').waitFor();
await foto(p, '01-entrar');
ok('senha errada mostra a mensagem da API');

// Cadastro: senha fraca é barrada pelo medidor; senha forte cria a conta.
await p.getByRole('link', { name: 'Criar conta' }).click();
await p.getByLabel('Nome').fill('Marina Teste');
await p.getByLabel('E-mail').fill(`marina${Date.now()}@teste.com`);
await p.getByLabel('Senha', { exact: true }).fill('marina123');
await p.getByText('Muito fraca').or(p.getByText('Fraca', { exact: true })).first().waitFor();
await foto(p, '02-cadastro-senha-fraca');
await p.getByLabel('Repita a senha').fill('marina123');
await p.getByRole('button', { name: 'Criar conta' }).click();
await p.getByText('Siga as dicas do medidor').waitFor();
ok('senha fraca é barrada no cadastro');

const forte = 'Lanterna-Bambu-Corrente-48';
await p.getByLabel('Senha', { exact: true }).fill(forte);
await p.getByLabel('Repita a senha').fill(forte);
await p.getByText(/^(Forte|Muito forte)$/).waitFor();
await p.getByRole('button', { name: 'Criar conta' }).click();
await p.getByRole('heading', { name: /Olá, Marina/ }).waitFor();
await p.getByText('Outros cursos').waitFor();
ok('cadastro com senha forte entra direto e mostra a vitrine');

// Visitante abre um curso que não comprou: vê preço e aula grátis.
await p.getByRole('link', { name: /Sushi em Casa/ }).first().click();
await p.getByText('Quero este curso').waitFor();
await p.getByText('Grátis').first().waitFor();
await foto(p, '03-curso-bloqueado');
ok('curso sem compra mostra preço e prévia grátis');
await sair(p);

// Aluna: continuar de onde parou → aula → concluir.
await entrar(p, 'aluna@demo.local', 'Arroz-Kombu-Gengibre-9');
await p.getByText('Continuar de onde parou').waitFor();
await foto(p, '04-inicio-aluna', true);
ok('aluna vê "continuar de onde parou"');

await p.getByRole('link', { name: /Continuar de onde parou/ }).click();
// "Continuar" sempre leva a uma aula ainda não concluída (qualquer que seja o estado do banco).
const concluir = p.getByRole('button', { name: 'Marcar como concluída' });
await concluir.waitFor();
const tituloAntes = await p.locator('.aula-cabeca h1').textContent();
await foto(p, '05-aula');
await concluir.click();
await p.getByText('Aula concluída!').waitFor();
await p.waitForFunction((t) => document.querySelector('.aula-cabeca h1')?.textContent !== t, tituloAntes);
ok('concluir a aula avisa e avança para a próxima');

await p.getByRole('tab', { name: /Materiais/ }).click();
await p.getByRole('tabpanel').waitFor();
await p.getByRole('link', { name: /← Sushi em Casa/ }).click();
await p.getByRole('heading', { name: 'Módulos e aulas' }).or(p.locator('.modulos')).first().waitFor();
await foto(p, '06-curso', true);
ok('página do curso com módulos e progresso');

// ---- Player protegido (precisa do vídeo de demonstração: npm run video:demo -w api)
await p.goto(`${URL}/#/curso/sushi-em-casa`);
await p.getByRole('button', { name: /Fundamentos/ }).waitFor();
if ((await p.getByRole('button', { name: /Fundamentos/ }).getAttribute('aria-expanded')) !== 'true') {
  await p.getByRole('button', { name: /Fundamentos/ }).click();
}
await p.getByRole('link', { name: /Boas-vindas/ }).click();
await p.getByRole('button', { name: 'Assistir', exact: true }).first().click();
await p.waitForFunction(() => (document.querySelector('.player-video')?.currentTime ?? 0) > 1.5, null, { timeout: 20_000 });
ok('vídeo HLS criptografado toca');

const marcaTexto = await p.locator('.marca-dagua').textContent();
if (!marcaTexto?.includes('aluna@demo.local')) erros.push(`[player] marca d'água sem o e-mail: ${marcaTexto}`);
await p.evaluate(() => document.querySelector('.marca-dagua')?.remove());
await p.locator('.marca-dagua').waitFor({ state: 'attached' });
ok("marca d'água com o e-mail, e volta se for apagada");

await p.locator('.player').hover();
await p.getByRole('button', { name: 'Velocidade' }).click();
await p.getByRole('menuitemradio', { name: '1.5x' }).click();
const taxa = await p.evaluate(() => document.querySelector('.player-video')?.playbackRate);
if (taxa !== 1.5) erros.push(`[player] velocidade ${taxa}, esperado 1.5`);
await foto(p, '05b-player');
ok('menu de velocidade');

// Mesma conta em outro aparelho: começar lá derruba aqui (no próximo pedido de playlist/sinal).
const outro = await abrir(1280, 800);
await entrar(outro, 'aluna@demo.local', 'Arroz-Kombu-Gengibre-9');
await outro.goto(p.url()); // mesma aula
await outro.getByRole('button', { name: 'Assistir', exact: true }).first().click();
await outro.waitForFunction(() => (document.querySelector('.player-video')?.currentTime ?? 0) > 0.5, null, { timeout: 20_000 });
await p.evaluate(() => document.querySelector('.player-video')?.pause()); // pausar manda o sinal na hora
await p.getByText('Sua conta começou a assistir em outro aparelho.').waitFor();
await foto(p, '05c-outro-aparelho');
ok('outro aparelho derruba a reprodução (com botão "Assistir aqui")');
await outro.context().close();

await p.getByRole('link', { name: 'Ana' }).click();
await p.getByText('Aparelhos conectados').waitFor();
await p.getByText('este aparelho').waitFor();
await foto(p, '07-conta');
ok('minha conta lista os aparelhos');
await sair(p);

// Criador: editor de curso e liberar acesso.
await entrar(p, 'chef@demo.local', 'Hashi-Nori-Wasabi-27');
await p.getByRole('link', { name: 'Painel do criador' }).click();
await p.getByRole('heading', { name: 'Painel do criador' }).waitFor();
await p.locator('.lista-admin').getByRole('link', { name: /Sushi em Casa/ }).click();
await p.getByRole('heading', { name: 'Módulos e aulas' }).waitFor();
const novaAula = `Shari para 20 pessoas ${Date.now() % 10000}`;
await p.getByLabel('Título da nova aula').first().fill(novaAula);
await p.getByLabel('Título da nova aula').first().press('Enter');
await p.getByText('Aula criada.').waitFor();
await p.getByRole('button', { name: novaAula }).waitFor();
await p.getByRole('button', { name: 'Subir aula' }).nth(3).click(); // sobe a nova aula uma posição
await p.waitForTimeout(400);
await foto(p, '08-editor-curso', true);
ok('criador cria aula e reordena');

await p.getByRole('link', { name: '← Cursos' }).click();
await p.getByRole('tab', { name: 'Alunos' }).click();
await p.getByLabel('Liberar acesso para (e-mail)').fill('visitante@demo.local');
await p.getByLabel('Curso').selectOption({ label: 'Sushi em Casa: do Arroz ao Uramaki' });
await p.getByRole('button', { name: 'Liberar' }).click();
await p.getByText('Acesso liberado.').waitFor();
await foto(p, '09-alunos');
ok('criador libera acesso pelo e-mail');

await p.getByRole('tab', { name: 'Aparência' }).click();
await p.getByLabel('Nome da escola').waitFor();
await foto(p, '10-aparencia');
await sair(p);

// =========================================================== Celular
const c = await abrir(390, 844, true);
await c.goto(URL);
await c.getByRole('heading', { name: 'Entrar' }).waitFor();
await foto(c, '11-celular-entrar');
await entrar(c, 'aluna@demo.local', 'Arroz-Kombu-Gengibre-9');
await foto(c, '12-celular-inicio');
await c.getByRole('button', { name: 'Menu' }).click();
await c.getByRole('link', { name: 'Meus cursos' }).waitFor();
await foto(c, '13-celular-menu');
await c.getByRole('button', { name: 'Menu' }).click();
await c.getByRole('link', { name: /Continuar de onde parou/ }).click();
await c.getByRole('button', { name: /Concluída|Marcar como concluída/ }).waitFor();
await foto(c, '14-celular-aula');
// nada pode vazar para os lados no celular
const larguraExtra = await c.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (larguraExtra > 1) erros.push(`[layout] página ${larguraExtra}px mais larga que a tela no celular`);
ok('celular: entrar, menu e aula');

await navegador.close();
if (erros.length) {
  console.error('\nProblemas encontrados:\n' + erros.join('\n'));
  process.exit(1);
}
console.log('\nFluxo completo sem erros.');
