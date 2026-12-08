"use client";

import { CheckCircle2, MinusCircle } from "lucide-react";
import { Section, Group, Metric, MetricStrip, Table, Th, Td, Tag } from "@/components/workbench";

/* Shape written by backend/app/services/statistics.py */
export interface StatTest { name: string; label: string; statistic: number | null; p_value: number | null; df?: number | null }
export interface StatInterval { estimate: number | null; ci_low: number | null; ci_high: number | null; level: number; label: string }
export interface StatResultData {
  kind: string;
  sentence: string;
  p_value: number | null;
  significant: boolean;
  recommended?: string;
  why?: string;
  tests?: StatTest[];
  difference?: StatInterval;
  effect_size?: { name: string; value: number | null; magnitude: string; [k: string]: unknown };
  groups?: Array<{ group: string; n: number; mean: number | null; median: number | null; std: number | null }>;
  pairwise?: { method: string; correction: string; pairs: { a: string; b: string; difference: number | null; p_value: number | null; p_adjusted: number | null; significant: boolean }[] };
  strongest_cells?: { row: string; column: string; observed: number; expected: number | null; residual: number | null }[];
  variants?: { variant: string; visitors: number; conversions: number; rate: number }[];
  variant_names?: { A: string; B: string };
  probability_b_better?: number;
  relative_lift?: number | null;
  rows_used?: number;
  left_out_groups?: number;
}

export function fmt(v: number | null | undefined, digits = 3) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(2);
  return Number(v.toPrecision(digits)).toString();
}

export function pValue(p: number | null | undefined) {
  if (p == null) return "—";
  return p < 0.001 ? "< 0.001" : p.toFixed(3);
}

/** Estimate with its confidence interval on a line through zero (zero = no difference). */
export function IntervalStrip({ interval }: { interval: StatInterval }) {
  const { estimate, ci_low, ci_high } = interval;
  if (estimate == null || ci_low == null || ci_high == null) return null;
  const lo = Math.min(ci_low, 0);
  const hi = Math.max(ci_high, 0);
  const pad = (hi - lo) * 0.08 || 1;
  const x = (v: number) => 8 + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 384;
  const excludesZero = ci_low > 0 || ci_high < 0;
  return (
    <figure className="space-y-2">
      <svg viewBox="0 0 400 44" className="h-11 w-full" role="img"
           aria-label={`${interval.label}: ${fmt(estimate)}, ${Math.round(interval.level * 100)}% interval ${fmt(ci_low)} to ${fmt(ci_high)}`}>
        <line x1={8} x2={392} y1={22} y2={22} stroke="var(--separator)" />
        <line x1={x(0)} x2={x(0)} y1={6} y2={38} stroke="var(--viz-reference)" strokeDasharray="3 3" />
        <line x1={x(ci_low)} x2={x(ci_high)} y1={22} y2={22} stroke="var(--viz-series-1)" strokeWidth={3} strokeLinecap="round" />
        <circle cx={x(estimate)} cy={22} r={6} fill="var(--viz-series-1)" stroke="hsl(var(--card))" strokeWidth={2} />
        <text x={x(0)} y={42} textAnchor="middle" fontSize={11} fill="hsl(var(--muted-foreground))">0</text>
      </svg>
      <figcaption className="text-subhead text-muted-foreground">
        {interval.label}: <span className="tabular-nums text-foreground">{fmt(estimate)}</span>, {Math.round(interval.level * 100)}% interval{" "}
        <span className="tabular-nums">{fmt(ci_low)} to {fmt(ci_high)}</span>
        {excludesZero ? " (excludes 0)" : " (includes 0: no difference is plausible)"}
      </figcaption>
    </figure>
  );
}

/** A test result as Sections: the reading, the interval, then the tables behind it. */
export function StatResult({ result }: { result: StatResultData }) {
  return (
    <div className="space-y-8">
      <Section title="Result" tour="stat-result">
        <div className="flex items-start gap-3">
          {result.significant
            ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            : <MinusCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
          <div className="min-w-0 space-y-2">
            <p className="text-callout leading-relaxed text-foreground">{result.sentence}</p>
            <div className="flex flex-wrap gap-1.5">
              <Tag tone={result.significant ? "primary" : "neutral"}>
                {result.significant ? "Significant at 5%" : "Not significant at 5%"}
              </Tag>
              <Tag><span className="tabular-nums">p {pValue(result.p_value)}</span></Tag>
              {result.effect_size && (
                <Tag><span className="tabular-nums">{result.effect_size.name} {fmt(result.effect_size.value, 2)} · {result.effect_size.magnitude}</span></Tag>
              )}
              {result.probability_b_better != null && (
                <Tag><span className="tabular-nums">P(B better) {(result.probability_b_better * 100).toFixed(1)}%</span></Tag>
              )}
            </div>
          </div>
        </div>
        {result.difference && (
          <Group padded tour="stat-interval">
            <IntervalStrip interval={result.difference} />
          </Group>
        )}
      </Section>

      {result.variants && (
        <Section title="Variants" tour="stat-variants">
          <MetricStrip className="@2xl:grid-cols-2">
            {result.variants.map((v) => (
              <Metric
                key={v.variant}
                label={`${v.variant}${result.variant_names ? ` · ${result.variant_names[v.variant as "A" | "B"]}` : ""}`}
                value={`${(v.rate * 100).toFixed(2)}%`}
                detail={`${v.conversions.toLocaleString()} of ${v.visitors.toLocaleString()}`}
              />
            ))}
          </MetricStrip>
        </Section>
      )}

      {result.tests && result.tests.length > 0 && (
        <Section title="Tests" description={result.why} tour="stat-tests">
          <Group>
            <Table>
              <thead>
                <tr>
                  <Th>Test</Th>
                  <Th align="right">Statistic</Th>
                  <Th align="right">p-value</Th>
                </tr>
              </thead>
              <tbody>
                {result.tests.map((t) => (
                  <tr key={t.name}>
                    <Td>
                      {t.label}
                      {t.name === result.recommended && <Tag tone="primary" className="ml-2">Used</Tag>}
                    </Td>
                    <Td align="right">{fmt(t.statistic)}</Td>
                    <Td align="right">{pValue(t.p_value)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Group>
        </Section>
      )}

      {result.groups && (
        <Section title="Groups" tour="stat-groups">
          <Group>
            <Table>
              <thead>
                <tr>
                  <Th>Group</Th>
                  <Th align="right">Rows</Th>
                  <Th align="right">Mean</Th>
                  <Th align="right">Median</Th>
                  <Th align="right">Std. dev.</Th>
                </tr>
              </thead>
              <tbody>
                {result.groups.map((g) => (
                  <tr key={g.group}>
                    <Td className="max-w-[200px] truncate"><span title={g.group}>{g.group}</span></Td>
                    <Td align="right">{g.n}</Td>
                    <Td align="right">{fmt(g.mean)}</Td>
                    <Td align="right">{fmt(g.median)}</Td>
                    <Td align="right">{fmt(g.std)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Group>
        </Section>
      )}

      {result.pairwise && (
        <Section
          tour="stat-pairs"
          title="Pairs"
          description={`${result.pairwise.method}, p-values adjusted for ${result.pairwise.pairs.length} comparisons (${result.pairwise.correction}).`}
        >
          <Group>
            <Table>
              <thead>
                <tr>
                  <Th>Pair</Th>
                  <Th align="right">Difference</Th>
                  <Th align="right">Adjusted p</Th>
                  <Th align="right">Differs?</Th>
                </tr>
              </thead>
              <tbody>
                {result.pairwise.pairs.map((p) => (
                  <tr key={`${p.a}-${p.b}`}>
                    <Td>{p.a} vs {p.b}</Td>
                    <Td align="right">{fmt(p.difference)}</Td>
                    <Td align="right">{pValue(p.p_adjusted)}</Td>
                    <Td align="right">{p.significant ? "Yes" : "No"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Group>
        </Section>
      )}

      {result.strongest_cells && (
        <Section tour="stat-cells" title="Strongest combinations" description="Combinations furthest from what independence would give (standardised residual).">
          <Group>
            <Table>
              <thead>
                <tr>
                  <Th>Combination</Th>
                  <Th align="right">Seen</Th>
                  <Th align="right">Expected</Th>
                  <Th align="right">Residual</Th>
                </tr>
              </thead>
              <tbody>
                {result.strongest_cells.map((c) => (
                  <tr key={`${c.row}-${c.column}`}>
                    <Td>{c.row} × {c.column}</Td>
                    <Td align="right">{c.observed}</Td>
                    <Td align="right">{fmt(c.expected)}</Td>
                    <Td align="right">{fmt(c.residual, 2)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Group>
        </Section>
      )}
    </div>
  );
}
