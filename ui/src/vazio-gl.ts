/**
 * O buraco negro da tela de entrada.
 *
 * Porte do passe de ESPAÇO do portfólio (jp-portfolio/components/vazio-gl.ts),
 * sem os passes de hachura, X e tinta — aqueles contam a história daquele
 * site. Aqui sobra o essencial: céu estrelado, disco de acreção e a queda.
 *
 * Cada pixel lança um raio que curva perto do horizonte segundo a geodésica
 * de Schwarzschild (Rs = 1), cruza o disco e, se escapar, pega o céu. Não é
 * uma imagem de buraco negro: é a trajetória da luz resolvida na placa de
 * vídeo, e é por isso que a distorção fica certa sozinha quando a câmera
 * chega perto.
 *
 * O QUE `queda` FAZ (0 = longe, 1 = no fundo):
 *   · a câmera cai de 24 para 4,3 raios, em progressão geométrica — queda
 *     livre acelera, e o `pow` reproduz isso sem precisar simular;
 *   · o campo de visão abre de 0,78 para 1,55 radianos, e é essa abertura
 *     que entorta o céu nas bordas.
 *
 * ONDE O MERGULHO PARA, E POR QUÊ
 *
 * Em 4,3 raios — bem longe do horizonte, e isso é escolha de imagem.
 *
 * A borda interna do disco fica em 2,2 raios. Passando disso a câmera
 * entra DENTRO do buraco do disco: ele deixa de envolver a vista e escapa
 * para fora do quadro, sobrando sombra no meio e vazio em volta. Foi o
 * "breu" que apareceu no primeiro desenho — tecnicamente certo e morto na
 * tela.
 *
 * Em 4,3 a câmera ainda está fora do disco, então ele cruza o quadro em
 * faixas, por cima e por baixo, e a lente enrola a metade de trás por
 * cima da sombra. A sombra fica com ~15° de raio angular contra os ~57°
 * que a tela cobre: presente, dominante, e sem engolir a cena.
 *
 */

type Opcoes = {
  /** Metade dos passos e metade da resolução. Para telas pequenas e GPU fraca. */
  leve?: boolean;
  /** Chamado se a GPU devolver o contexto. Quem chama decide o que mostrar. */
  aoPerder?: () => void;
};

export type Motor = {
  /** `tempo` em segundos (contínuo); `queda` de 0 a 1. */
  desenhar(tempo: number, queda: number): void;
  redimensionar(): void;
  destruir(): void;
};

/* --- ruído: hash e valor-ruído, iguais aos do portfólio ---------------- */

const RUIDO = /* glsl */ `
float hash13(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vruido3(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x), mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x), mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
}
float fbm3(vec3 p){ float a = 0.5; float s = 0.0; for (int i = 0; i < 4; i++){ s += a * vruido3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s / 0.9375; }
`;

const VS = /* glsl */ `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const fs = (passos: number) => /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTempo;
uniform float uQueda;
${RUIDO}

/* Do roxo da marca ao branco. O meio é o #8257f5 da IVE, rebaixado: no
   disco ele aparece multiplicado pela intensidade, e na cor cheia estouraria. */
vec3 paletaDisco(float t){
  vec3 a = vec3(0.055, 0.035, 0.115);
  vec3 b = vec3(0.420, 0.270, 0.820);
  vec3 d = vec3(0.980, 0.960, 1.000);
  vec3 col = mix(a, b, smoothstep(0.02, 0.40, t));
  return mix(col, d, smoothstep(0.40, 1.0, t));
}

vec3 ceu(vec3 d){
  vec3 nb = normalize(vec3(0.32, 1.0, -0.42));
  float lat = dot(d, nb);
  float banda = exp(-lat * lat / 0.03);
  float n1 = fbm3(d * 2.4 + vec3(0.0, 0.0, uTempo * 0.003));
  float n2 = fbm3(d * 6.0 + 11.0);
  // base quase preta, com um resto de roxo: é o --fundo da IVE visto de longe
  vec3 col = vec3(0.0150, 0.0140, 0.0320);
  col += vec3(0.058, 0.050, 0.086) * banda * (0.35 + 1.3 * n1);
  col += vec3(0.010, 0.009, 0.014) * n1 * n1 * n1;
  col *= 1.0 - 0.78 * smoothstep(0.40, 0.66, n2) * banda;
  for (int l = 0; l < 2; l++){
    float fl = float(l);
    float esc = 64.0 * pow(1.9, fl);
    vec3 q = d * esc;
    vec3 id = floor(q);
    vec3 f = fract(q) - 0.5;
    float h = hash13(id + fl * 31.7);
    float lim = 0.80 - 0.12 * banda;
    if (h > lim){
      vec3 o = (hash33(id + fl * 7.3) - 0.5) * 0.5;
      float br = (h - lim) / (1.0 - lim);
      float tam = 0.10 + 0.14 * br;
      float s = smoothstep(tam, 0.0, length(f - o));
      float temp = hash13(id * 1.7 + 4.0);
      // estrelas quase brancas, as frias puxando para o lilás
      vec3 tom = mix(vec3(0.84, 0.84, 0.97), vec3(1.0, 0.97, 0.95), temp);
      float cint = 0.78 + 0.22 * sin(uTempo * (0.8 + 2.5 * temp) + h * 40.0);
      col += tom * s * (0.3 + 3.2 * br * br) * cint;
    }
  }
  return col;
}

float texturaDisco(float a, float r, float t){
  float ang = a + t * pow(r, -1.5) * 0.9;
  // fino no raio e longo no ângulo: a textura vira risco, e não bolha
  return fbm3(vec3(cos(ang) * 1.3, sin(ang) * 1.3, r * 5.5));
}

vec4 disco(vec3 hit, float r, vec3 v){
  float a = atan(hit.z, hit.x);
  /* Dois relógios defasados, com peso em triângulo: a textura é função do
     tempo e cresceria sem limite. Trocando de um para o outro no meio do
     período, o disco nunca repete e nunca salta. */
  float per = 240.0;
  float t1 = mod(uTempo, per);
  float t2 = mod(uTempo + per * 0.5, per);
  float w1 = 1.0 - abs(2.0 * t1 / per - 1.0);
  float n = texturaDisco(a, r, t1) * w1 + texturaDisco(a, r, t2) * (1.0 - w1);
  n = smoothstep(0.42, 0.68, n);
  /* O expoente 1,35 no lugar de 2,0 é o que faz o disco virar FAIXA.
     Caindo com 1/r² ele morria por volta de r = 10 e sobrava um anel
     curto; mais lento, ele chega aos 26 raios ainda visível e cruza o
     quadro inteiro, por cima e por baixo. */
  float I = pow(3.0 / r, 1.35) * smoothstep(2.3, 2.9, r) * (1.0 - smoothstep(17.0, 26.0, r));
  /* Doppler relativístico: o lado que vem na nossa direção fica muito mais
     claro que o que foge. É o que faz o anel ser assimétrico — e é física,
     não um degradê escolhido a olho. */
  float b = min(sqrt(0.5 / max(r - 1.0, 0.05)), 0.7);
  float gam = 1.0 / sqrt(1.0 - b * b);
  vec3 vd = normalize(vec3(-hit.z, 0.0, hit.x));
  float cosT = dot(vd, -normalize(v));
  float D = 1.0 / (gam * (1.0 - b * cosT));
  float g = sqrt(max(1.0 - 1.0 / r, 0.0));
  float realce = clamp(pow(D * g, 3.0), 0.05, 5.0);
  float temp = clamp(I * 0.9 * D * g + 0.12, 0.0, 1.5);
  vec3 c = paletaDisco(temp) * I * realce * (0.06 + 1.5 * n) * 1.9;
  float alfa = clamp(I * (0.12 + 0.9 * n) * 1.4, 0.0, 0.95);
  return vec4(c, alfa);
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  float sz = min(uRes.x, uRes.y);
  vec2 uv = (frag - 0.5 * uRes) / sz;
  /* A sombra DESCE conforme a queda. Centrada ela lê como um disco preto;
     baixa, com o disco passando por cima, ela lê como a cúpula que se vê
     mergulhando — que é o enquadramento da referência. */
  uv.y += 0.07 * uQueda;

  float dist = 24.0 * pow(4.3 / 24.0, uQueda);
  float incl = mix(0.15, 0.07, uQueda);
  float az = 0.6 + uTempo * 0.012 + uQueda * 1.1;
  vec3 cam = dist * vec3(cos(incl) * sin(az), sin(incl), -cos(incl) * cos(az));
  vec3 fw = normalize(-cam);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  float rl = -0.2;
  vec3 r2 = rt * cos(rl) + up * sin(rl);
  vec3 u2 = up * cos(rl) - rt * sin(rl);

  // o olho-de-peixe que abre na queda: ver o cabeçalho do arquivo
  float campo = mix(0.78, 1.55, smoothstep(0.2, 1.0, uQueda));
  float lu = length(uv);
  float ang = lu * campo;
  vec2 du = uv / max(lu, 1e-5);
  vec3 v = normalize(fw * cos(ang) + (du.x * r2 + du.y * u2) * sin(ang));

  vec3 p = cam;
  vec3 hv = cross(p, v);
  float h2 = dot(hv, hv);
  vec3 col = vec3(0.0);
  float alfa = 0.0;
  bool preso = false;
  for (int i = 0; i < ${passos}; i++){
    float rr = dot(p, p);
    float r = sqrt(rr);
    if (r < 1.0){ preso = true; break; }
    if (r > 40.0 && dot(p, v) > 0.0) break;
    // passo proporcional à distância: fino perto do horizonte, largo longe
    float dt = clamp(0.11 * (r - 0.85), 0.012, 2.2);
    v += -1.5 * h2 * p / (rr * rr * r) * dt;
    vec3 np = p + v * dt;
    // trocou de lado do plano do disco entre um passo e outro: interpola o cruzamento
    if (p.y * np.y < 0.0){
      vec3 hit = p + (np - p) * (p.y / (p.y - np.y));
      float hr = length(hit.xz);
      if (hr > 2.2 && hr < 26.0){
        vec4 dc = disco(hit, hr, v);
        col += (1.0 - alfa) * dc.rgb;
        alfa += (1.0 - alfa) * dc.a;
        if (alfa > 0.97) break;
      }
    }
    p = np;
  }
  if (!preso && alfa < 0.97) col += (1.0 - alfa) * ceu(normalize(v));
  // tom: comprime o alto sem cortar, senão o miolo do disco vira chapa branca
  col = 1.0 - exp(-col * 1.45);
  gl_FragColor = vec4(col, 1.0);
}
`;

function compilar(gl: WebGLRenderingContext, tipo: number, fonte: string) {
  const s = gl.createShader(tipo);
  if (!s) return null;
  gl.shaderSource(s, fonte);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error("vazio: shader não compilou —", gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export function criarMotor(
  canvas: HTMLCanvasElement,
  { leve = false, aoPerder }: Opcoes = {},
): Motor | null {
  const gl =
    (canvas.getContext("webgl", { antialias: false, alpha: false }) as
      | WebGLRenderingContext
      | null) ??
    (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
  if (!gl) return null;

  const vs = compilar(gl, gl.VERTEX_SHADER, VS);
  const ps = compilar(gl, gl.FRAGMENT_SHADER, fs(leve ? 64 : 112));
  if (!vs || !ps) return null;

  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, ps);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error("vazio: programa não linkou —", gl.getProgramInfoLog(prog));
    return null;
  }
  gl.useProgram(prog);

  // Um triângulo que cobre a tela inteira. Dois triângulos seriam um quad,
  // mas aí a diagonal do meio é rasterizada duas vezes.
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const uRes = gl.getUniformLocation(prog, "uRes");
  const uTempo = gl.getUniformLocation(prog, "uTempo");
  const uQueda = gl.getUniformLocation(prog, "uQueda");

  /* Marchar raio é caro por pixel. Renderizar abaixo da resolução da tela e
     deixar o CSS esticar é o que mantém 60 quadros — e num campo de
     estrelas o borrão não aparece. */
  const escala = leve ? 0.5 : 0.72;
  let vivo = true;

  const aoPerderContexto = (e: Event) => {
    e.preventDefault();
    vivo = false;
    aoPerder?.();
  };
  canvas.addEventListener("webglcontextlost", aoPerderContexto);

  function redimensionar() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * dpr * escala));
    const h = Math.max(1, Math.round(r.height * dpr * escala));
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    gl!.viewport(0, 0, w, h);
  }

  redimensionar();

  return {
    desenhar(tempo, queda) {
      if (!vivo) return;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTempo, tempo);
      gl.uniform1f(uQueda, queda);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    redimensionar,
    destruir() {
      vivo = false;
      canvas.removeEventListener("webglcontextlost", aoPerderContexto);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(ps);
    },
  };
}
