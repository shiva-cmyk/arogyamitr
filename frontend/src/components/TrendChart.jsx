import { useId, useMemo, useState } from "react";

import { useTranslation } from "react-i18next";

import { formatDate } from "../lib/format";

const WIDTH = 640;
const HEIGHT = 200;
const PAD = { top: 16, right: 56, bottom: 28, left: 44 };

const niceTicks = (min, max, count = 4) => {
    if (min === max) return [min];
    const step = (max - min) / count;
    const magnitude = 10 ** Math.floor(Math.log10(step));
    const nice = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((m) => m >= step) || step;
    const start = Math.ceil(min / nice) * nice;
    const ticks = [];
    for (let v = start; v <= max + 1e-9; v += nice) ticks.push(Number(v.toFixed(6)));
    return ticks;
};

const directLabel = (s) => s.shortLabel || (s.label.length <= 9 ? s.label : null);

/**
 * Line chart over time for one measure (or two, e.g. systolic/diastolic).
 *
 * points: [{ date, values: [number, number?] }]
 * series: [{ label }] (1 or 2). Two series get a legend and direct labels;
 *         one series is named by the title.
 * band:   optional { min, max } reference range shaded behind the line.
 */
export const TrendChart = ({ title, unit, points, series = [{ label: title }], band, formatX = formatDate }) => {
    const { t } = useTranslation("common");
    const [hover, setHover] = useState(null);
    const id = useId();

    const geometry = useMemo(() => {
        if (points.length === 0) return null;

        const times = points.map((p) => new Date(p.date).getTime());
        const values = points.flatMap((p) => p.values.filter((v) => typeof v === "number"));
        const bandValues = band ? [band.min, band.max].filter((v) => typeof v === "number") : [];
        let low = Math.min(...values, ...bandValues);
        let high = Math.max(...values, ...bandValues);
        const padding = (high - low || Math.abs(high) || 1) * 0.12;
        low -= padding;
        high += padding;

        const minT = Math.min(...times);
        const maxT = Math.max(...times);
        const innerW = WIDTH - PAD.left - PAD.right;
        const innerH = HEIGHT - PAD.top - PAD.bottom;

        const x = (t) => PAD.left + (maxT === minT ? innerW / 2 : ((t - minT) / (maxT - minT)) * innerW);
        const y = (v) => PAD.top + (1 - (v - low) / (high - low)) * innerH;

        return { times, x, y, ticks: niceTicks(low, high), low, high };
    }, [points, band]);

    if (!geometry) {
        return <p className="subtle">{t("chart.noReadings")}</p>;
    }

    const { times, x, y, ticks } = geometry;
    const colors = ["var(--series-1)", "var(--series-2)"];
    const last = points[points.length - 1];

    const onMove = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const svgX = ((event.clientX - rect.left) / rect.width) * WIDTH;
        let nearest = 0;
        times.forEach((t, i) => {
            if (Math.abs(x(t) - svgX) < Math.abs(x(times[nearest]) - svgX)) nearest = i;
        });
        setHover(nearest);
    };

    const hovered = hover !== null ? points[hover] : null;

    return (
        <figure style={{ margin: 0 }} className="stack-sm">
            <figcaption className="row-between">
                <strong id={`${id}-title`}>{title}</strong>
                {series.length > 1 && (
                    <span className="row" aria-hidden>
                        {series.map((s, i) => (
                            <span key={s.label} className="row subtle" style={{ gap: 6 }}>
                                <span style={{ width: 14, height: 3, borderRadius: 2, background: colors[i] }} />
                                {s.label}
                            </span>
                        ))}
                    </span>
                )}
            </figcaption>

            <div style={{ position: "relative" }}>
                <svg
                    viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                    width="100%"
                    role="img"
                    aria-labelledby={`${id}-title`}
                    onPointerMove={onMove}
                    onPointerLeave={() => setHover(null)}
                    style={{ display: "block", touchAction: "pan-y" }}
                >
                    {band && (typeof band.min === "number" || typeof band.max === "number") && (
                        <rect
                            x={PAD.left}
                            width={WIDTH - PAD.left - PAD.right}
                            y={y(typeof band.max === "number" ? band.max : geometry.high)}
                            height={
                                y(typeof band.min === "number" ? band.min : geometry.low) -
                                y(typeof band.max === "number" ? band.max : geometry.high)
                            }
                            fill="var(--chart-band)"
                        />
                    )}

                    {ticks.map((tick) => (
                        <g key={tick}>
                            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--chart-grid)" />
                            <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--text-subtle)">
                                {tick}
                            </text>
                        </g>
                    ))}

                    {[0, points.length - 1].filter((i, idx, arr) => arr.indexOf(i) === idx).map((i) => (
                        <text
                            key={i}
                            x={x(times[i])}
                            y={HEIGHT - 8}
                            textAnchor={i === 0 && points.length > 1 ? "start" : "end"}
                            fontSize="11"
                            fill="var(--text-subtle)"
                        >
                            {formatX(points[i].date)}
                        </text>
                    ))}

                    {series.map((s, si) => {
                        const coords = points
                            .map((p, i) => (typeof p.values[si] === "number" ? [x(times[i]), y(p.values[si])] : null))
                            .filter(Boolean);

                        return (
                            <g key={s.label}>
                                {coords.length > 1 && (
                                    <polyline
                                        points={coords.map((c) => c.join(",")).join(" ")}
                                        fill="none"
                                        stroke={colors[si]}
                                        strokeWidth="2"
                                        strokeLinejoin="round"
                                        strokeLinecap="round"
                                    />
                                )}
                                {coords.map(([cx, cy], i) => (
                                    <circle key={i} cx={cx} cy={cy} r="4" fill={colors[si]} stroke="var(--surface)" strokeWidth="2" />
                                ))}
                                {/* Direct labels only when they fit the right margin
                                    (translated labels can be long; the legend
                                    above always names the series). */}
                                {series.length > 1 && typeof last.values[si] === "number" && directLabel(s) && (
                                    <text
                                        x={x(times[times.length - 1]) + 8}
                                        y={y(last.values[si])}
                                        dy="0.32em"
                                        fontSize="11"
                                        fill="var(--text-muted)"
                                    >
                                        {directLabel(s)}
                                    </text>
                                )}
                            </g>
                        );
                    })}

                    {hovered && (
                        <line
                            x1={x(times[hover])}
                            x2={x(times[hover])}
                            y1={PAD.top}
                            y2={HEIGHT - PAD.bottom}
                            stroke="var(--text-subtle)"
                            strokeDasharray="3 3"
                        />
                    )}
                </svg>

                {hovered && (
                    <div
                        role="status"
                        className="card card-tight"
                        style={{
                            position: "absolute",
                            top: 0,
                            left: `${(x(times[hover]) / WIDTH) * 100}%`,
                            transform: x(times[hover]) > WIDTH / 2 ? "translateX(-105%)" : "translateX(5%)",
                            padding: "6px 10px",
                            pointerEvents: "none",
                            fontSize: "0.85rem",
                            whiteSpace: "nowrap",
                        }}
                    >
                        <div className="subtle">{formatX(hovered.date)}</div>
                        {series.map((s, i) =>
                            typeof hovered.values[i] === "number" ? (
                                <div key={s.label}>
                                    {series.length > 1 && `${s.label}: `}
                                    <strong>{hovered.values[i]}</strong> {unit}
                                </div>
                            ) : null
                        )}
                        {hovered.note && <div className="subtle">{hovered.note}</div>}
                    </div>
                )}
            </div>

            {band && (
                <span className="subtle">
                    {typeof band.min === "number" && typeof band.max === "number"
                        ? t("chart.referenceRange", { min: band.min, max: band.max, unit })
                        : typeof band.max === "number"
                            ? t("chart.referenceBelow", { max: band.max, unit })
                            : t("chart.referenceAbove", { min: band.min, unit })}
                </span>
            )}

            <details>
                <summary className="subtle" style={{ cursor: "pointer" }}>{t("chart.showTable")}</summary>
                <div className="table-wrap">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>{t("chart.date")}</th>
                                {series.map((s) => <th key={s.label}>{t("chart.seriesWithUnit", { label: s.label, unit })}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {points.map((p, i) => (
                                <tr key={i}>
                                    <td>{formatX(p.date)}</td>
                                    {series.map((s, si) => <td key={s.label}>{p.values[si] ?? "—"}</td>)}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </details>
        </figure>
    );
};
