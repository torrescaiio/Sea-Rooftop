// ---------------------------------------------------------------------------
// Vendas por garçom: importação do Softcom (favorito) e da planilha antiga,
// e os cálculos dos KPIs do módulo Vendas.
// ---------------------------------------------------------------------------
import { appDb } from "./firebase";

export const ORIGEM_SOFTCOM = "https://searooftop.meusoftcom.com.br";
export const COL_GARCOM = "vendas_garcom";
export const COL_PERIODO = "vendas_periodo";
const PLANILHA_ANTIGA = "https://script.google.com/macros/s/AKfycbzZjwaEDHoyuIuBZ3omHGDmPxD3HA82b8In6ocV3Yp0s-6lzqeXjTs5EDUJ4HQmhx6k/exec";

export interface ItemVenda { codigo: string; nome: string; grupo: string; quantidade: number; valor: number; lucro: number }
export interface Comanda { codigo: string; data: string; hora: string; quantidade: number; valor: number; situacao: string }
export interface RegistroVendas {
  id: string;
  periodo: string;            // "2026-11"
  chave: string;              // "edson"
  vendedor: string;           // "Edson"
  vendedorSoftcom?: string;   // "EDSON DAVI"
  vendedorId?: string;
  total: number;
  quantidade: number;
  canceladas: number;
  itens: ItemVenda[];
  vendas: Comanda[];          // vazio nos meses vindos da planilha antiga
  fonte: "softcom" | "planilha";
  atualizadoEm: string;
}
export interface Periodo { id: string; periodo: string; totalCasa: number; fonte: string; coletadoEm: string }

// ---- Nomes ----
const APELIDOS: Record<string, string> = {
  "BYANCA SILVA RIBEIRO": "Byanca", BYANCA: "Byanca",
  YASMIM: "Yasmin", YASMIN: "Yasmin",
  "MARIA MISSIELLE ALVES DE SOUZA": "Missiele", MISSIELE: "Missiele", MISSIELLE: "Missiele",
  "EDSON DAVI": "Edson", EDSON: "Edson",
  "MARIA CLARA": "Clara", "ALINE CAMELO": "Aline", "CAIO TORRES": "Caio",
  "CAIXA/EVENTOS": "Caixa/Eventos",
};
/** Quem lança no Softcom mas não é garçom do salão (caixa, recepção, gerência). */
export const FORA_DO_RANKING = new Set(["Clara", "Aline", "Caio", "Caixa/Eventos"]);

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
export const nomeCurto = (nome: string): string => {
  const n = semAcento(String(nome || "").trim()).toUpperCase().replace(/\s+/g, " ");
  if (APELIDOS[n]) return APELIDOS[n];
  const primeiro = n.split(" ")[0] || "Sem nome";
  return primeiro.charAt(0) + primeiro.slice(1).toLowerCase();
};
const chaveDe = (nome: string) => semAcento(nome).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sem-nome";

// ---- Categorias (agrupam os grupos do Softcom) ----
export const CATEGORIAS = [
  "Entradas", "Porções", "Principais", "Sobremesas", "Drinks", "Happy hour",
  "Cervejas", "Vinhos", "Destilados", "Sem álcool", "Outros", "Couvert",
] as const;
export type Categoria = typeof CATEGORIAS[number];

export const categoriaDe = (grupo: string): Categoria => {
  const g = semAcento(grupo || "").toUpperCase();
  if (g === "TAXAS") return "Couvert";
  if (g.startsWith("ENTRADA")) return "Entradas";
  if (g.startsWith("PORC")) return "Porções";
  if (g.startsWith("PRINCIPA")) return "Principais";
  if (g.startsWith("SOBREMESA")) return "Sobremesas";
  if (g.startsWith("DRINK")) return "Drinks";
  if (g.startsWith("HAPPY")) return "Happy hour";
  if (g.startsWith("CERVEJA")) return "Cervejas";
  if (g.includes("VINHO") || g.includes("ESPUMANTE")) return "Vinhos";
  if (["DOSES", "WHISKY", "VODKA", "LICOR", "GIN", "CACHACA", "TEQUILA", "RUM"].some(x => g.startsWith(x))) return "Destilados";
  if (g.includes("NAO ALCO") || g.startsWith("BEBIDAS N") || g.startsWith("REFRIG") || g.startsWith("SUCO") || g.startsWith("AGUA")) return "Sem álcool";
  return "Outros";
};

// ---- Formatação ----
export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const brl0 = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const pct = (n: number, casas = 0) => (n * 100).toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: casas }) + "%";
export const nomeMes = (periodo: string, curto = false) => {
  const [a, m] = periodo.split("-").map(Number);
  if (curto) return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][m - 1]}/${String(a).slice(2)}`;
  const s = new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const periodoAnterior = (periodo: string) => {
  const [a, m] = periodo.split("-").map(Number);
  const d = new Date(a, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

// ---- Validação do pacote que chega do Softcom ----
const numero = (v: any) => (typeof v === "number" && isFinite(v) ? v : NaN);
const texto = (v: any, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

export function validarPacote(p: any): { periodo: string; totalCasa: number; coletadoEm: string; garcons: any[] } {
  if (!p || p.tipo !== "softcom-vendas" || p.versao !== 1) throw new Error("Formato de dados desconhecido.");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.periodo)) throw new Error("Mês inválido.");
  if (!Array.isArray(p.garcons) || !p.garcons.length || p.garcons.length > 50) throw new Error("Lista de vendedores inválida.");
  for (const g of p.garcons) {
    if (!texto(g.nome) || !Array.isArray(g.itens) || !Array.isArray(g.vendas)) throw new Error("Vendedor sem dados.");
    if (g.itens.length > 3000 || g.vendas.length > 6000) throw new Error("Volume de dados acima do esperado.");
    if ([g.total, g.quantidade, g.canceladas].some(x => isNaN(numero(x)))) throw new Error(`Totais inválidos para ${g.nome}.`);
    for (const i of g.itens) if (isNaN(numero(i.valor)) || isNaN(numero(i.quantidade))) throw new Error(`Item inválido em ${g.nome}.`);
    for (const v of g.vendas) if (isNaN(numero(v.valor)) || !/^\d{4}-\d{2}-\d{2}$/.test(v.data)) throw new Error(`Comanda inválida em ${g.nome}.`);
  }
  return p;
}

/** Grava (ou regrava) um mês inteiro vindo do Softcom. */
export async function salvarPacoteSoftcom(bruto: any): Promise<{ periodo: string; vendedores: number; total: number }> {
  const p = validarPacote(bruto);
  const agora = new Date().toISOString();
  const existentes = (await appDb.getAll(COL_GARCOM)).filter((r: any) => r.periodo === p.periodo);
  const gravados = new Set<string>();
  // Dois cadastros do Softcom com o mesmo nome curto viram um só registro
  const porChave = new Map<string, any>();
  for (const g of p.garcons) {
    const vendedor = nomeCurto(g.nome);
    const chave = chaveDe(vendedor);
    const atual = porChave.get(chave);
    const itens: ItemVenda[] = g.itens.map((i: any) => ({
      codigo: texto(i.codigo, 20), nome: texto(i.nome), grupo: texto(i.grupo, 80) || "SEM GRUPO",
      quantidade: i.quantidade, valor: i.valor, lucro: numero(i.lucro) || 0,
    }));
    const vendas: Comanda[] = g.vendas.map((v: any) => ({
      codigo: texto(v.codigo, 20), data: v.data, hora: texto(v.hora, 5), quantidade: numero(v.quantidade) || 0, valor: v.valor, situacao: texto(v.situacao, 30),
    }));
    if (atual) {
      atual.total += g.total; atual.quantidade += g.quantidade; atual.canceladas += g.canceladas;
      atual.itens.push(...itens); atual.vendas.push(...vendas);
      atual.vendedorSoftcom += " + " + texto(g.nome);
    } else {
      porChave.set(chave, {
        periodo: p.periodo, chave, vendedor, vendedorSoftcom: texto(g.nome), vendedorId: texto(String(g.id), 20),
        total: g.total, quantidade: g.quantidade, canceladas: g.canceladas, itens, vendas,
        fonte: "softcom", atualizadoEm: agora, createdAt: agora,
      });
    }
  }
  for (const [chave, doc] of porChave) {
    const id = `${p.periodo}_${chave}`;
    await appDb.set(COL_GARCOM, id, doc);
    gravados.add(id);
  }
  for (const r of existentes) if (!gravados.has(r.id)) await appDb.delete(COL_GARCOM, r.id);
  const total = Math.round(p.garcons.reduce((s: number, g: any) => s + g.total, 0) * 100) / 100;
  await appDb.set(COL_PERIODO, p.periodo, {
    periodo: p.periodo, totalCasa: numero(p.totalCasa) || total, fonte: "softcom", porGrupo: somarGrupos([...porChave.values()]),
    coletadoEm: texto(p.coletadoEm, 40) || agora, createdAt: agora,
  });
  return { periodo: p.periodo, vendedores: porChave.size, total };
}

const MESES: Record<string, string> = {
  JANEIRO: "01", FEVEREIRO: "02", MARCO: "03", ABRIL: "04", MAIO: "05", JUNHO: "06",
  JULHO: "07", AGOSTO: "08", SETEMBRO: "09", OUTUBRO: "10", NOVEMBRO: "11", DEZEMBRO: "12",
};

/** Importa uma vez o histórico da planilha antiga (só itens, sem comandas). Não sobrescreve meses que já vieram do Softcom. */
export async function importarPlanilhaAntiga(ano: number): Promise<string[]> {
  const r = await fetch(PLANILHA_ANTIGA);
  if (!r.ok) throw new Error("Não foi possível ler a planilha antiga.");
  const j = await r.json();
  if (!j?.sucesso || !Array.isArray(j.dados)) throw new Error("A planilha antiga não retornou dados.");
  const periodosSoftcom = new Set((await appDb.getAll(COL_PERIODO)).filter((p: any) => p.fonte === "softcom").map((p: any) => p.periodo));
  const grupos = new Map<string, any>();
  for (const v of j.dados) {
    const mm = MESES[semAcento(String(v.periodo || "")).toUpperCase()];
    if (!mm) continue;
    const periodo = `${ano}-${mm}`;
    if (periodosSoftcom.has(periodo)) continue;
    const vendedor = nomeCurto(v.garcom);
    const id = `${periodo}_${chaveDe(vendedor)}`;
    if (!grupos.has(id)) grupos.set(id, { periodo, chave: chaveDe(vendedor), vendedor, total: 0, quantidade: 0, canceladas: 0, itens: [], vendas: [], fonte: "planilha" });
    const g = grupos.get(id);
    const valor = Number(v.valorVenda) || 0, qtd = Number(v.quantidade) || 0;
    g.total += valor; g.quantidade += qtd;
    g.itens.push({ codigo: "", nome: String(v.nome || ""), grupo: String(v.grupo || "SEM GRUPO"), quantidade: qtd, valor, lucro: 0 });
  }
  const agora = new Date().toISOString();
  const totais = new Map<string, number>();
  for (const [id, g] of grupos) {
    g.total = Math.round(g.total * 100) / 100;
    await appDb.set(COL_GARCOM, id, { ...g, atualizadoEm: agora, createdAt: agora });
    totais.set(g.periodo, (totais.get(g.periodo) || 0) + g.total);
  }
  for (const [periodo, total] of totais) {
    const porGrupo = somarGrupos([...grupos.values()].filter(g => g.periodo === periodo));
    await appDb.set(COL_PERIODO, periodo, { periodo, totalCasa: Math.round(total * 100) / 100, fonte: "planilha", porGrupo, coletadoEm: agora, createdAt: agora });
  }
  return [...totais.keys()].sort();
}

// ---- Faturamento por grupo do Softcom (todos os vendedores somados) ----
export interface GrupoMes { grupo: string; valor: number; quantidade: number }

const somarGrupos = (registros: { itens: ItemVenda[] }[]): GrupoMes[] => {
  const m = new Map<string, GrupoMes>();
  for (const r of registros) for (const i of r.itens || []) {
    const g = (i.grupo || "SEM GRUPO").trim().toUpperCase();
    const atual = m.get(g) || { grupo: g, valor: 0, quantidade: 0 };
    atual.valor += Number(i.valor) || 0; atual.quantidade += Number(i.quantidade) || 0;
    m.set(g, atual);
  }
  return [...m.values()].map(x => ({ ...x, valor: Math.round(x.valor * 100) / 100 })).sort((a, b) => b.valor - a.valor);
};

/** Nome do grupo para exibir ("BEBIDAS NÃO ALCOLICAS" -> "Bebidas não alcoólicas"). */
export const nomeGrupo = (g: string) => {
  const fixos: Record<string, string> = {
    TAXAS: "Couvert (taxas)", "BEBIDAS NÃO ALCOLICAS": "Bebidas não alcoólicas", PORCOES: "Porções",
    "VINHO ROSÉ": "Vinho rosé", "MENU EVENTO": "Menu evento", "HAPPY HOUR": "Happy hour",
  };
  if (fixos[g]) return fixos[g];
  const s = g.toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/**
 * Faturamento por grupo em cada mês. Usa o resumo gravado em vendas_periodo;
 * meses antigos sem resumo são calculados a partir de vendas_garcom e o resumo é gravado.
 */
export async function carregarGruposPorMes(): Promise<{ periodo: string; grupos: GrupoMes[]; total: number }[]> {
  const periodos = (await appDb.getAll(COL_PERIODO)) as any[];
  const faltando = periodos.filter(p => !Array.isArray(p.porGrupo));
  if (faltando.length) {
    const regs = (await appDb.getAll(COL_GARCOM)) as RegistroVendas[];
    for (const p of faltando) {
      p.porGrupo = somarGrupos(regs.filter(r => r.periodo === p.periodo));
      try { await appDb.update(COL_PERIODO, p.id, { porGrupo: p.porGrupo }); } catch { /* sem permissão de gravar: só exibe */ }
    }
  }
  return periodos
    .map(p => ({ periodo: p.periodo as string, grupos: p.porGrupo as GrupoMes[], total: (p.porGrupo as GrupoMes[]).reduce((s, g) => s + g.valor, 0) }))
    .sort((a, b) => a.periodo.localeCompare(b.periodo));
}

// ---- KPIs ----
export interface Resumo {
  vendedor: string;
  faturamento: number;           // itens (sem couvert, se excluído)
  couvert: number;
  itens: number;
  comandas: number | null;       // null quando o mês veio da planilha antiga
  ticket: number | null;
  itensPorComanda: number | null;
  porCategoria: Record<string, { valor: number; quantidade: number }>;
  produtos: { nome: string; grupo: string; quantidade: number; valor: number }[];
  porDiaSemana: { comandas: number; valor: number }[];   // 0 = domingo; dia de operação (madrugada conta no dia anterior)
  porHora: { comandas: number; valor: number }[];        // 0..23
  canceladas: number;
}

const ehCancelada = (c: Comanda) => /CANCEL/i.test(c.situacao || "");

export function resumir(registros: RegistroVendas[], incluirCouvert: boolean, rotulo?: string): Resumo {
  const porCategoria: Resumo["porCategoria"] = {};
  const produtos = new Map<string, { nome: string; grupo: string; quantidade: number; valor: number }>();
  let faturamento = 0, couvert = 0, itens = 0, canceladas = 0;
  let comandas: number | null = 0;
  const porDiaSemana = Array.from({ length: 7 }, () => ({ comandas: 0, valor: 0 }));
  const porHora = Array.from({ length: 24 }, () => ({ comandas: 0, valor: 0 }));
  for (const r of registros) {
    canceladas += r.canceladas || 0;
    for (const i of r.itens) {
      const cat = categoriaDe(i.grupo);
      if (cat === "Couvert") { couvert += i.valor; if (!incluirCouvert) continue; }
      faturamento += i.valor; itens += i.quantidade;
      const c = (porCategoria[cat] ||= { valor: 0, quantidade: 0 });
      c.valor += i.valor; c.quantidade += i.quantidade;
      const k = i.nome.toUpperCase();
      const p = produtos.get(k) || { nome: i.nome, grupo: i.grupo, quantidade: 0, valor: 0 };
      p.quantidade += i.quantidade; p.valor += i.valor; produtos.set(k, p);
    }
    if (!r.vendas?.length) { comandas = null; continue; }
    for (const v of r.vendas) {
      if (ehCancelada(v)) continue;
      if (comandas !== null) comandas++;
      const [a, m, d] = v.data.split("-").map(Number);
      const h = Number((v.hora || "00").slice(0, 2));
      const dia = new Date(a, m - 1, d - (h < 6 ? 1 : 0)).getDay();
      porDiaSemana[dia].comandas++; porDiaSemana[dia].valor += v.valor;
      porHora[h].comandas++; porHora[h].valor += v.valor;
    }
  }
  return {
    vendedor: rotulo || registros[0]?.vendedor || "",
    faturamento, couvert, itens, canceladas,
    comandas: comandas || (comandas === 0 ? 0 : null),
    ticket: comandas ? faturamento / comandas : null,
    itensPorComanda: comandas ? itens / comandas : null,
    porCategoria,
    produtos: [...produtos.values()].sort((x, y) => y.valor - x.valor),
    porDiaSemana, porHora,
  };
}
