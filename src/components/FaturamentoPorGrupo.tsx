import React, { useEffect, useMemo, useState } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { Layers } from "lucide-react";
import { carregarGruposPorMes, nomeGrupo, brl, brl0, pct, GrupoMes } from "../vendasUtils";

// Paleta categórica validada para fundo escuro, em ordem fixa. Cada grupo mantém a
// mesma cor em todos os meses (a cor segue o grupo, não a posição no mês).
const CORES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const COR_OUTROS = "#5b6474";
const FUNDO = "#0A0A0A";
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// Vinho tinto, vinhos brancos, rosé e espumantes aparecem juntos como "Vinhos"
const juntar = (grupo: string) => (/VINHO|ESPUMANTE/.test(grupo) ? "VINHOS" : grupo);

interface Fatia { grupo: string; nome: string; valor: number; cor: string; detalhe?: string }

/** Faturamento de cada grupo do Softcom no mês escolhido, somando todos os vendedores. */
export default function FaturamentoPorGrupo() {
  const [dados, setDados] = useState<{ periodo: string; grupos: GrupoMes[]; total: number }[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);
  const [ano, setAno] = useState("");
  const [mes, setMes] = useState<number | "ano">("ano");
  const [destaque, setDestaque] = useState<string | null>(null);

  useEffect(() => {
    carregarGruposPorMes()
      .then(d => {
        setDados(d);
        if (d.length) {
          const ultimo = d[d.length - 1].periodo;
          setAno(ultimo.slice(0, 4));
          setMes(Number(ultimo.slice(5, 7)) - 1);
        }
      })
      .catch(() => setErro(true))
      .finally(() => setCarregando(false));
  }, []);

  const anos = useMemo(() => [...new Set(dados.map(d => d.periodo.slice(0, 4)))].sort().reverse(), [dados]);
  const doAno = useMemo(() => dados.filter(d => d.periodo.startsWith(ano)), [dados, ano]);
  const mesesComDados = useMemo(() => new Set(doAno.map(d => Number(d.periodo.slice(5, 7)) - 1)), [doAno]);

  // Cores fixas no ano: os 8 grupos que mais faturaram no ano ganham cor; o resto vira "Outros"
  const coresDoAno = useMemo(() => {
    const soma = new Map<string, number>();
    doAno.forEach(d => d.grupos.forEach(g => { const k = juntar(g.grupo); soma.set(k, (soma.get(k) || 0) + g.valor); }));
    const ordem = [...soma.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    return new Map(ordem.slice(0, CORES.length).map((g, i) => [g, CORES[i]]));
  }, [doAno]);

  const { fatias, total } = useMemo(() => {
    const soma = new Map<string, number>();
    const fonte = mes === "ano" ? doAno : doAno.filter(d => Number(d.periodo.slice(5, 7)) - 1 === mes);
    fonte.forEach(d => d.grupos.forEach(g => { const k = juntar(g.grupo); soma.set(k, (soma.get(k) || 0) + g.valor); }));
    const principais: Fatia[] = [];
    let outros = 0;
    const nomesOutros: string[] = [];
    soma.forEach((valor, grupo) => {
      if (valor <= 0) return;
      const cor = coresDoAno.get(grupo);
      if (cor) principais.push({ grupo, nome: nomeGrupo(grupo), valor, cor });
      else { outros += valor; nomesOutros.push(nomeGrupo(grupo)); }
    });
    principais.sort((a, b) => b.valor - a.valor);
    if (outros > 0) principais.push({ grupo: "__outros", nome: "Outros", valor: outros, cor: COR_OUTROS, detalhe: nomesOutros.sort().join(", ") });
    return { fatias: principais, total: principais.reduce((s, f) => s + f.valor, 0) };
  }, [doAno, mes, coresDoAno]);

  if (carregando) return <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl p-6 text-sm text-slate-500">Carregando faturamento por grupo…</div>;
  if (erro) return <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl p-6 text-sm text-rose-300">Não foi possível carregar o faturamento por grupo.</div>;
  if (!dados.length) return null;

  const rotuloPeriodo = mes === "ano" ? `Ano de ${ano}` : `${MESES_LONGOS[mes].charAt(0).toUpperCase() + MESES_LONGOS[mes].slice(1)} de ${ano}`;
  const fatiaAtiva = fatias.find(f => f.grupo === destaque) || null;

  return (
    <div className="bg-[#0A0A0A] border border-white/10 rounded-2xl p-5 md:p-6 min-w-0">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-white tracking-widest uppercase flex items-center gap-2">
            <Layers className="h-4 w-4 text-cyan-400" /> Faturamento por grupo
          </h3>
          <p className="text-[11px] text-slate-500 mt-1">Quanto cada grupo do Softcom faturou, somando todos os vendedores.</p>
        </div>
        {anos.length > 1 && (
          <select value={ano} onChange={e => { setAno(e.target.value); setMes("ano"); }} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-sm text-slate-200">
            {anos.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
      </div>

      {/* Seletor de mês */}
      <div className="flex flex-wrap gap-1.5 mb-5">
        {MESES.map((m, i) => {
          const tem = mesesComDados.has(i);
          const ativo = mes === i;
          return (
            <button key={m} disabled={!tem} onClick={() => setMes(i)}
              className={`min-w-[44px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer disabled:cursor-not-allowed ${ativo ? "bg-cyan-600 text-white" : tem ? "bg-slate-800 text-slate-300 hover:bg-slate-700" : "bg-transparent text-slate-700 border border-slate-800"}`}>
              {m}
            </button>
          );
        })}
        <button onClick={() => setMes("ano")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${mes === "ano" ? "bg-cyan-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>
          Ano todo
        </button>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-6 items-center">
        {/* Pizza (rosca) com o total no meio */}
        <div className="relative h-[260px] sm:h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={fatias} dataKey="valor" nameKey="nome" innerRadius="58%" outerRadius="92%" paddingAngle={0}
                stroke={FUNDO} strokeWidth={2} startAngle={90} endAngle={-270} isAnimationActive={false}
                onMouseEnter={(_: any, i: number) => setDestaque(fatias[i]?.grupo || null)} onMouseLeave={() => setDestaque(null)}>
                {fatias.map(f => (
                  <Cell key={f.grupo} fill={f.cor} fillOpacity={destaque && destaque !== f.grupo ? 0.35 : 1} />
                ))}
              </Pie>
              <Tooltip
                cursor={false}
                content={({ active, payload }: any) => {
                  if (!active || !payload?.length) return null;
                  const f: Fatia = payload[0].payload;
                  return (
                    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-xl max-w-[220px]">
                      <p className="font-semibold text-white">{f.nome}</p>
                      <p className="text-slate-300 font-mono">{brl(f.valor)} · {pct(f.valor / (total || 1), 1)}</p>
                      {f.detalhe && <p className="text-slate-500 mt-1">{f.detalhe}</p>}
                    </div>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-10">
            {fatiaAtiva ? (
              <>
                <span className="text-[11px] text-slate-400 truncate max-w-full">{fatiaAtiva.nome}</span>
                <span className="text-xl sm:text-2xl font-bold text-white">{brl0(fatiaAtiva.valor)}</span>
                <span className="text-xs text-slate-400">{pct(fatiaAtiva.valor / (total || 1), 1)} do total</span>
              </>
            ) : (
              <>
                <span className="text-[11px] text-slate-400">{rotuloPeriodo}</span>
                <span className="text-xl sm:text-2xl font-bold text-white">{brl0(total)}</span>
                <span className="text-xs text-slate-500">faturamento total</span>
              </>
            )}
          </div>
        </div>

        {/* Legenda com valores */}
        <div className="space-y-1">
          {fatias.map(f => (
            <div key={f.grupo} onMouseEnter={() => setDestaque(f.grupo)} onMouseLeave={() => setDestaque(null)}
              title={f.detalhe ? `Outros: ${f.detalhe}` : undefined}
              className={`flex items-center gap-2 sm:gap-3 px-1 sm:px-2 py-1.5 rounded-lg transition ${destaque === f.grupo ? "bg-white/[0.05]" : ""}`}>
              <span className="h-3 w-3 rounded-sm shrink-0" style={{ background: f.cor }} />
              <span className="flex-1 min-w-0 text-xs sm:text-sm text-slate-200 truncate">{f.nome}</span>
              <span className="text-xs sm:text-sm font-mono tabular-nums text-slate-200 whitespace-nowrap">{brl0(f.valor)}</span>
              <span className="w-12 shrink-0 text-right text-[11px] sm:text-xs font-mono tabular-nums text-slate-400">{pct(f.valor / (total || 1), 1)}</span>
            </div>
          ))}
          {fatias.some(f => f.detalhe) && (
            <p className="text-[11px] text-slate-500 px-2 pt-1">Outros: {fatias.find(f => f.detalhe)?.detalhe}.</p>
          )}
        </div>
      </div>
    </div>
  );
}
