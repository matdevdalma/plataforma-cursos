/**
 * Teste de fumaça: com a API rodando (modo produção, PostgreSQL de verdade), percorre o caminho
 * principal pela rede, como um aluno faria. Usado no CI. URL padrão: http://localhost:3333
 */
const BASE = process.env.URL_API ?? 'http://localhost:3333';
let cookie = '';

async function pedir(metodo, caminho, corpo) {
  const r = await fetch(BASE + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const setCookie = r.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const dados = await r.json().catch(() => ({}));
  return { status: r.status, dados };
}
function conferir(cond, msg) {
  if (!cond) {
    console.error('✗', msg);
    process.exit(1);
  }
  console.log('✓', msg);
}

const cursos = await pedir('GET', '/api/cursos');
conferir(cursos.status === 200 && cursos.dados.length >= 1, 'vitrine pública lista os cursos');

const errado = await pedir('POST', '/api/auth/login', { email: 'aluna@demo.local', senha: 'senha-errada-000' });
conferir(errado.status === 401, 'senha errada: 401');

const login = await pedir('POST', '/api/auth/login', { email: 'aluna@demo.local', senha: 'Arroz-Kombu-Gengibre-9' });
// Em produção o cookie é Secure com prefixo __Host-; fora dela (teste local em http) é só "sessao".
const nomeCookie = process.env.NODE_ENV === 'production' ? '__Host-sessao=' : 'sessao=';
conferir(login.status === 200 && cookie.startsWith(nomeCookie), `login devolve o cookie ${nomeCookie.slice(0, -1)}`);

const eu = await pedir('GET', '/api/auth/eu');
conferir(eu.status === 200 && eu.dados.email === 'aluna@demo.local', 'cookie identifica a aluna');

const curso = await pedir('GET', '/api/cursos/sushi-em-casa');
const aula = curso.dados.modulos[1].aulas[0];
const marcar = await pedir('PUT', `/api/aulas/${aula.id}/concluida`, { concluida: true });
conferir(marcar.status === 200 && marcar.dados.concluida, 'marcar aula como concluída');
const semVideo = await pedir('POST', `/api/aulas/${aula.id}/reproducao`);
conferir(semVideo.status === 404, 'aula sem vídeo não abre o player');

const csrf = await fetch(`${BASE}/api/auth/sair`, { method: 'POST', headers: { cookie, origin: 'https://malicioso.com' } });
conferir(csrf.status === 403, 'pedido de outro site é recusado (CSRF)');

const site = await fetch(`${BASE}/`);
conferir(site.status === 200 && (await site.text()).includes('<div id="raiz">'), 'a API serve o site compilado');
console.log('\nFumaça ok.');
