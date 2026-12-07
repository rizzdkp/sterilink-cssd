import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import type { Ratio, ReportTrend, TrendPoint, TrendRange } from '@/server/reports';

const RANGE_OPTIONS: { value: TrendRange; label: string }[] = [
  { value: '3', label: '3 bulan' },
  { value: '6', label: '6 bulan' },
  { value: '12', label: '12 bulan' },
  { value: 'period', label: 'Periode terpilih' },
];

function formatDuration(value: number | null): string {
  if (value === null) return 'Tidak ada data';
  return value >= 24 ? `${(value / 24).toFixed(1)} hari` : `${value.toFixed(1)} jam`;
}

function formatRatioCell(ratio: Ratio): string {
  if (ratio.denominator === 0) return 'Tidak ada data (0 dari 0)';
  const percent = ((ratio.numerator / ratio.denominator) * 100).toFixed(1);
  return `${percent}% (${ratio.numerator} dari ${ratio.denominator})`;
}

function formatTurnaroundCell(point: TrendPoint): string {
  if (point.turnaround.n === 0 || point.turnaround.median === null || point.turnaround.p90 === null) {
    return 'Tidak ada data (n = 0)';
  }
  return `${formatDuration(point.turnaround.median)} / ${formatDuration(point.turnaround.p90)} (n = ${point.turnaround.n})`;
}

function hasAnyVolume(point: TrendPoint): boolean {
  const v = point.volume;
  return v.received + v.packed + v.released + v.rejectedLoads + v.dispatched + v.recallsOpened + v.recallsClosed > 0;
}

function RatioTrendChart({
  title,
  subtitle,
  points,
  pick,
  barColor,
}: {
  title: string;
  subtitle: string;
  points: TrendPoint[];
  pick: (point: TrendPoint) => Ratio;
  barColor: string;
}) {
  const rowHeight = 28;
  const topPad = 24;
  const bottomPad = 8;
  const width = 540;
  const height = topPad + points.length * rowHeight + bottomPad;
  const trackX = 78;
  const trackW = 246;
  const textX = 336;

  const rates = points
    .map((point) => {
      const ratio = pick(point);
      return ratio.denominator > 0 ? (ratio.numerator / ratio.denominator) * 100 : 0;
    })
    .filter((value) => value > 0);
  const highest = rates.length > 0 ? Math.max(...rates) : 0;
  const scaleMax = Math.min(100, Math.max(20, Math.ceil(highest / 10) * 10));
  const ticks = [0, scaleMax / 2, scaleMax];

  const summary = points.map((point) => `${point.label}: ${formatRatioCell(pick(point))}`).join('; ');

  return (
    <figure className="trend-panel">
      <div className="trend-panel__head">
        <h3>{title}</h3>
        <span className="trend-panel__caption">{subtitle}</span>
      </div>
      <svg
        className="trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Grafik tren bulanan ${title}. ${summary}. Rincian lengkap tersedia pada tabel data tren bulanan di bawah.`}
      >
        {ticks.map((tick) => {
          const x = trackX + (tick / scaleMax) * trackW;
          return (
            <g key={tick}>
              <line x1={x} y1={topPad - 4} x2={x} y2={height - bottomPad} stroke="#dce4ec" strokeWidth={1} />
              <text x={x} y={13} textAnchor={tick === 0 ? 'start' : tick === scaleMax ? 'end' : 'middle'} fontSize={11} fill="#455267">
                {tick}%
              </text>
            </g>
          );
        })}

        {points.map((point, index) => {
          const ratio = pick(point);
          const y = topPad + index * rowHeight;
          const barY = y + 6;
          const barH = 14;
          const hasData = ratio.denominator > 0;
          const pct = hasData ? (ratio.numerator / ratio.denominator) * 100 : 0;
          const barW = hasData && ratio.numerator > 0 ? Math.max(4, Math.min(trackW, (pct / scaleMax) * trackW)) : 0;
          const labelText = formatRatioCell(ratio);

          return (
            <g key={point.month}>
              <title>
                {point.label}: {labelText}
              </title>
              <text x={0} y={y + 17} fontSize={12} fontWeight={500} fill="#142136">
                {point.label}
              </text>
              {hasData ? (
                <>
                  <rect x={trackX} y={barY} width={trackW} height={barH} rx={4} fill="#f3f6f9" />
                  {barW > 0 ? <rect x={trackX} y={barY} width={barW} height={barH} rx={4} fill={barColor} /> : null}
                  <text x={textX} y={y + 17} fontSize={12} fontWeight={600} fill="#142136">
                    {labelText}
                  </text>
                </>
              ) : (
                <>
                  <rect
                    x={trackX + 0.5}
                    y={barY + 0.5}
                    width={trackW - 1}
                    height={barH - 1}
                    rx={4}
                    fill="none"
                    stroke="#b9c6d3"
                    strokeDasharray="4 4"
                  />
                  <text x={textX} y={y + 17} fontSize={12} fill="#455267">
                    {labelText}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function TurnaroundTrendChart({ points }: { points: TrendPoint[] }) {
  const rowHeight = 28;
  const topPad = 24;
  const bottomPad = 8;
  const width = 540;
  const height = topPad + points.length * rowHeight + bottomPad;
  const trackX = 78;
  const trackW = 246;
  const textX = 336;

  const p90Values = points.map((p) => p.turnaround.p90 ?? 0);
  const highest = Math.max(0, ...p90Values);
  const scaleMax = Math.max(4, Math.ceil(highest / 4) * 4);
  const ticks = [0, scaleMax / 2, scaleMax];

  const summary = points.map((point) => `${point.label}: ${formatTurnaroundCell(point)}`).join('; ');

  return (
    <figure className="trend-panel">
      <div className="trend-panel__head">
        <h3>Waktu putar: terima sampai lepas</h3>
        <span className="trend-panel__caption">Median dan persentil 90 per paket dilepas</span>
      </div>
      <div className="trend-legend" aria-hidden="true">
        <span className="trend-legend__item">
          <span className="trend-legend__swatch trend-legend__swatch--primary" />
          Median
        </span>
        <span className="trend-legend__item">
          <span className="trend-legend__swatch trend-legend__swatch--p90" />
          Persentil 90
        </span>
        <span className="trend-legend__item">
          <span className="trend-legend__swatch trend-legend__swatch--empty" />
          Tidak ada data
        </span>
      </div>
      <svg
        className="trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Grafik tren bulanan Waktu putar terima sampai lepas. ${summary}. Rincian lengkap tersedia pada tabel data tren bulanan di bawah.`}
      >
        {ticks.map((tick) => {
          const x = trackX + (tick / scaleMax) * trackW;
          return (
            <g key={tick}>
              <line x1={x} y1={topPad - 4} x2={x} y2={height - bottomPad} stroke="#dce4ec" strokeWidth={1} />
              <text x={x} y={13} textAnchor={tick === 0 ? 'start' : tick === scaleMax ? 'end' : 'middle'} fontSize={11} fill="#455267">
                {tick} jam
              </text>
            </g>
          );
        })}

        {points.map((point, index) => {
          const y = topPad + index * rowHeight;
          const barY = y + 6;
          const barH = 14;
          const hasData = point.turnaround.n > 0 && point.turnaround.median !== null && point.turnaround.p90 !== null;
          const p90W = hasData ? Math.max(4, Math.min(trackW, (point.turnaround.p90! / scaleMax) * trackW)) : 0;
          const medW = hasData ? Math.max(4, Math.min(trackW, (point.turnaround.median! / scaleMax) * trackW)) : 0;
          const labelText = formatTurnaroundCell(point);

          return (
            <g key={point.month}>
              <title>
                {point.label}: {labelText}
              </title>
              <text x={0} y={y + 17} fontSize={12} fontWeight={500} fill="#142136">
                {point.label}
              </text>
              {hasData ? (
                <>
                  <rect x={trackX} y={barY} width={trackW} height={barH} rx={4} fill="#f3f6f9" />
                  <rect x={trackX} y={barY} width={p90W} height={barH} rx={4} fill="#e6f3fe" stroke="#005bab" strokeWidth={1} />
                  <rect x={trackX} y={barY + 3} width={medW} height={barH - 6} rx={2} fill="#005bab" />
                  <text x={textX} y={y + 17} fontSize={12} fontWeight={600} fill="#142136">
                    {labelText}
                  </text>
                </>
              ) : (
                <>
                  <rect
                    x={trackX + 0.5}
                    y={barY + 0.5}
                    width={trackW - 1}
                    height={barH - 1}
                    rx={4}
                    fill="none"
                    stroke="#b9c6d3"
                    strokeDasharray="4 4"
                  />
                  <text x={textX} y={y + 17} fontSize={12} fill="#455267">
                    {labelText}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function VolumeTrendChart({ points }: { points: TrendPoint[] }) {
  const rowHeight = 32;
  const topPad = 24;
  const bottomPad = 8;
  const width = 780;
  const height = topPad + points.length * rowHeight + bottomPad;
  const trackX = 82;
  const trackW = 410;
  const textX = 506;

  const maxCount = Math.max(0, ...points.flatMap((p) => [p.volume.received, p.volume.dispatched]));
  const scaleMax = Math.max(5, Math.ceil(maxCount / 5) * 5);
  const ticks = [0, Math.round(scaleMax / 2), scaleMax];

  const summary = points
    .map((point) =>
      hasAnyVolume(point)
        ? `${point.label}: ${point.volume.received} tray diterima, ${point.volume.released} batch dilepas, ${point.volume.dispatched} paket dikirim`
        : `${point.label}: Tidak ada data`,
    )
    .join('; ');

  return (
    <figure className="trend-panel trend-panel--wide">
      <div className="trend-panel__head">
        <h3>Volume operasional per bulan</h3>
        <div className="trend-legend" aria-hidden="true">
          <span className="trend-legend__item">
            <span className="trend-legend__swatch trend-legend__swatch--primary" />
            Tray diterima
          </span>
          <span className="trend-legend__item">
            <span className="trend-legend__swatch trend-legend__swatch--pass" />
            Paket dikirim
          </span>
          <span className="trend-legend__item">
            <span className="trend-legend__swatch trend-legend__swatch--empty" />
            Tidak ada data
          </span>
        </div>
      </div>
      <svg
        className="trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Grafik tren bulanan Volume operasional. ${summary}. Rincian lengkap tersedia pada tabel data tren bulanan di bawah.`}
      >
        {ticks.map((tick) => {
          const x = trackX + (tick / scaleMax) * trackW;
          return (
            <g key={tick}>
              <line x1={x} y1={topPad - 4} x2={x} y2={height - bottomPad} stroke="#dce4ec" strokeWidth={1} />
              <text x={x} y={13} textAnchor={tick === 0 ? 'start' : tick === scaleMax ? 'end' : 'middle'} fontSize={11} fill="#455267">
                {tick}
              </text>
            </g>
          );
        })}

        {points.map((point, index) => {
          const y = topPad + index * rowHeight;
          const active = hasAnyVolume(point);
          const recW = point.volume.received > 0 ? Math.max(4, (point.volume.received / scaleMax) * trackW) : 0;
          const dispW = point.volume.dispatched > 0 ? Math.max(4, (point.volume.dispatched / scaleMax) * trackW) : 0;
          const labelText = active
            ? `${point.volume.received} terima · ${point.volume.released} lepas · ${point.volume.dispatched} kirim`
            : 'Tidak ada data';

          return (
            <g key={point.month}>
              <title>
                {point.label}: {labelText}
              </title>
              <text x={0} y={y + 19} fontSize={12} fontWeight={500} fill="#142136">
                {point.label}
              </text>
              {active ? (
                <>
                  <rect x={trackX} y={y + 5} width={trackW} height={9} rx={3} fill="#f3f6f9" />
                  {recW > 0 ? <rect x={trackX} y={y + 5} width={recW} height={9} rx={3} fill="#005bab" /> : null}
                  <rect x={trackX} y={y + 16} width={trackW} height={9} rx={3} fill="#f3f6f9" />
                  {dispW > 0 ? <rect x={trackX} y={y + 16} width={dispW} height={9} rx={3} fill="#17603a" /> : null}
                  <text x={textX} y={y + 19} fontSize={12} fontWeight={600} fill="#142136">
                    {labelText}
                  </text>
                </>
              ) : (
                <>
                  <rect
                    x={trackX + 0.5}
                    y={y + 7.5}
                    width={trackW - 1}
                    height={15}
                    rx={4}
                    fill="none"
                    stroke="#b9c6d3"
                    strokeDasharray="4 4"
                  />
                  <text x={textX} y={y + 19} fontSize={12} fill="#455267">
                    Tidak ada data
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function TrendDashboard({
  trend,
  range,
  baseFrom,
  baseTo,
}: {
  trend: ReportTrend;
  range: TrendRange;
  baseFrom: string;
  baseTo: string;
}) {
  const exportHref = `/api/v1/cssd/exports?kind=trend&from=${trend.period.from}&to=${trend.period.to}`;

  return (
    <section className="card" aria-labelledby="tren-judul">
      <div className="trend-header">
        <div className="trend-header__copy">
          <h2 id="tren-judul">Tren bulanan</h2>
          <p className="muted">
            Perbandingan per bulan {trend.period.from} sampai {trend.period.to} ({trend.timeZone}). Setiap rasio mencantumkan pembilang dan
            penyebut; bulan tanpa aktivitas ditulis &ldquo;Tidak ada data&rdquo;.
          </p>
        </div>
        <nav className="trend-range" aria-label="Rentang tren bulanan">
          {RANGE_OPTIONS.map((option) => {
            const active = range === option.value;
            return (
              <Link
                key={option.value}
                href={`/cssd/reports?from=${baseFrom}&to=${baseTo}&trend=${option.value}#tren-judul`}
                className={`trend-range__link${active ? ' trend-range__link--active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                {option.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="trend-grid">
        <VolumeTrendChart points={trend.points} />
        <RatioTrendChart
          title="Dekontaminasi gagal"
          subtitle="Gagal per percobaan dekontaminasi"
          points={trend.points}
          pick={(point) => point.cleaningFail}
          barColor="#8b2938"
        />
        <RatioTrendChart
          title="Inspeksi tidak lulus"
          subtitle="Tidak lulus per inspeksi"
          points={trend.points}
          pick={(point) => point.inspectionFail}
          barColor="#8b2938"
        />
        <RatioTrendChart
          title="Paket ditolak unit"
          subtitle="Ditolak per konfirmasi unit"
          points={trend.points}
          pick={(point) => point.unitRejected}
          barColor="#784600"
        />
        <TurnaroundTrendChart points={trend.points} />
      </div>

      <div className="trend-table-block">
        <h3 id="tren-tabel-judul">Tabel data tren bulanan</h3>
        <p className="muted">
          Alternatif tabel untuk seluruh grafik di atas. Nilai tanpa penyebut ditampilkan sebagai &ldquo;Tidak ada data&rdquo;.
        </p>
        <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="tren-tabel-judul">
          <table className="plain-table trend-table">
            <caption className="visually-hidden">
              Data tren bulanan CSSD dari {trend.period.from} sampai {trend.period.to} pada zona waktu {trend.timeZone}
            </caption>
            <thead>
              <tr>
                <th scope="col">Bulan</th>
                <th scope="col">Tray diterima</th>
                <th scope="col">Paket dibuat</th>
                <th scope="col">Batch dilepas</th>
                <th scope="col">Batch ditolak</th>
                <th scope="col">Paket dikirim</th>
                <th scope="col">Waktu putar (median / P90)</th>
                <th scope="col">Dekontaminasi gagal</th>
                <th scope="col">Inspeksi tidak lulus</th>
                <th scope="col">Paket ditolak unit</th>
              </tr>
            </thead>
            <tbody>
              {trend.points.map((point) => (
                <tr key={point.month}>
                  <th scope="row">{point.label}</th>
                  <td className="num">{point.volume.received}</td>
                  <td className="num">{point.volume.packed}</td>
                  <td className="num">{point.volume.released}</td>
                  <td className="num">{point.volume.rejectedLoads}</td>
                  <td className="num">{point.volume.dispatched}</td>
                  <td className={`num${point.turnaround.n === 0 ? ' trend-table__empty' : ''}`}>{formatTurnaroundCell(point)}</td>
                  <td className={`num${point.cleaningFail.denominator === 0 ? ' trend-table__empty' : ''}`}>
                    {formatRatioCell(point.cleaningFail)}
                  </td>
                  <td className={`num${point.inspectionFail.denominator === 0 ? ' trend-table__empty' : ''}`}>
                    {formatRatioCell(point.inspectionFail)}
                  </td>
                  <td className={`num${point.unitRejected.denominator === 0 ? ' trend-table__empty' : ''}`}>
                    {formatRatioCell(point.unitRejected)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <a className="button button--secondary" href={exportHref}>
          <DownloadSimpleIcon aria-hidden size={16} weight="bold" />
          Unduh tren bulanan (CSV)
        </a>
      </div>
    </section>
  );
}
