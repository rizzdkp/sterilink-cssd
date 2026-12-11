import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/ssr';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AuditTrail } from '@/components/cssd/audit-trail';
import { NoAccess } from '@/components/cssd/no-access';
import { PageHeader } from '@/components/cssd/page-header';
import { CssdStatusTag, Tag } from '@/components/cssd/status-tag';
import { CASE_STATUS, LOSS_KIND, LOSS_ORIGIN, LOSS_STATUS, POSITION, QUALITY, lossSummary } from '@/lib/labels';
import { can, getActor } from '@/server/identity';
import { getTrace } from '@/server/pages';

type CaseTrace = NonNullable<NonNullable<Awaited<ReturnType<typeof getTrace>>>['found']>;

const CONDITION = { OK: 'baik', DAMAGED: 'rusak', MISSING: 'hilang' } as const;

/**
 * Riwayat per komponen satu kasus: isi set, jumlah yang dinyatakan unit saat kirim,
 * hasil inspeksi terakhir, dan kekurangan yang tercatat.
 */
function ComponentHistory({ found }: { found: CaseTrace }) {
  const latest = found.inspections[0];
  const declared = found.manifestLine?.components ?? [];
  const rows = latest
    ? latest.lines.map((line) => ({ id: line.id, componentId: line.componentId, name: line.name, expected: line.expected }))
    : declared.map((item) => ({ id: item.id, componentId: item.componentId, name: item.name, expected: item.expected }));
  if (rows.length === 0)
    return <p className="muted">Belum ada rincian komponen: tray belum diinspeksi dan tidak dikirim lewat manifest.</p>;
  return (
    <div className="scroll-x" tabIndex={0} role="region" aria-label={`Riwayat komponen ${found.code}`}>
      <table className="plain-table">
        <thead>
          <tr>
            <th scope="col">Komponen</th>
            <th scope="col" className="num">
              Isi set
            </th>
            <th scope="col" className="num">
              Dinyatakan unit
            </th>
            <th scope="col">Inspeksi terakhir</th>
            <th scope="col">Kekurangan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const statement = declared.find((item) => item.componentId === row.componentId || item.name === row.name);
            const line = latest?.lines.find((item) => item.id === row.id || item.name === row.name);
            const losses = found.losses.filter((loss) => loss.componentId === row.componentId || loss.name === row.name);
            return (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                <td className="num">{row.expected}</td>
                <td className="num">{statement ? statement.declared : '-'}</td>
                <td>
                  {line
                    ? `${line.actual} layak pakai, ${CONDITION[line.condition]}${line.note ? `: ${line.note}` : ''}`
                    : 'Belum diinspeksi'}
                </td>
                <td>
                  {losses.length === 0
                    ? '-'
                    : losses
                        .map(
                          (loss) =>
                            `${loss.code}: ${loss.quantity} ${LOSS_KIND[loss.kind].toLowerCase()}, ${LOSS_STATUS[loss.status].label.toLowerCase()}`,
                        )
                        .join('; ')}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
import { normalizeScanCode } from '@/server/queue/params';

export const metadata: Metadata = { title: 'Pelacakan' };

export default async function TracePage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const actor = await getActor();
  if (!actor || !can(actor, 'trace:read')) return <NoAccess />;
  const raw = (await searchParams).code;
  const input = typeof raw === 'string' ? raw : '';
  const code = input ? normalizeScanCode(input) : null;
  const trace = code ? await getTrace(actor, code) : null;
  const found = trace && (trace.pack || trace.load || trace.tray || trace.found);

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', 'Pelacakan']}
        title="Pelacakan"
        description="Cari kode paket, tray, batch atau kasus untuk melihat posisi terakhir dan seluruh riwayatnya."
      />
      <div className="stack">
        <form className="card trace-search" action="/cssd/trace" role="search">
          <label className="field field--grow">
            <span>Kode paket, tray, batch atau kasus</span>
            <input
              name="code"
              defaultValue={input}
              required
              maxLength={32}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="Contoh: PK-0047, TR-0001, BT-0021"
            />
          </label>
          <button type="submit" className="button button--primary">
            <MagnifyingGlassIcon aria-hidden size={16} weight="bold" />
            Telusuri
          </button>
        </form>

        {input && !code ? (
          <p className="hint-hold" role="alert">
            Format kode tidak dikenali. Gunakan huruf, angka dan tanda hubung.
          </p>
        ) : null}
        {code && !found ? (
          <p className="hint-hold" role="status">
            Kode {code} tidak ditemukan di fasilitas ini. Periksa label lalu coba lagi.
          </p>
        ) : null}

        {trace?.pack ? (
          <section className="card" aria-labelledby="paket-judul">
            <h2 id="paket-judul">Paket {trace.pack.code}</h2>
            <dl className="facts facts--wide">
              <div>
                <dt>Set</dt>
                <dd>{trace.pack.setTemplate?.name ?? '-'}</dd>
              </div>
              <div>
                <dt>Tray</dt>
                <dd className="num">
                  {trace.pack.tray ? <Link href={`/cssd/trace?code=${trace.pack.tray.code}`}>{trace.pack.tray.code}</Link> : '-'}
                </dd>
              </div>
              <div>
                <dt>Kasus</dt>
                <dd className="num">
                  {trace.pack.case ? <Link href={`/cssd/trace?code=${trace.pack.case.code}`}>{trace.pack.case.code}</Link> : '-'}
                </dd>
              </div>
              <div>
                <dt>Batch</dt>
                <dd className="num">
                  {trace.pack.load ? <Link href={`/cssd/batches/${trace.pack.load.code}`}>{trace.pack.load.code}</Link> : 'Belum dimuat'}
                </dd>
              </div>
              <div>
                <dt>Posisi</dt>
                <dd>
                  {POSITION[trace.pack.position]}
                  {trace.pack.destinationUnit ? ` (${trace.pack.destinationUnit.code})` : ''}
                  {trace.pack.location ? `, ${trace.pack.location.name}` : ''}
                </dd>
              </div>
              <div>
                <dt>Mutu</dt>
                <dd>
                  <Tag {...QUALITY[trace.pack.qualityStatus]} />
                </dd>
              </div>
              <div>
                <dt>Blok recall</dt>
                <dd>{trace.pack.blocked ? <Tag label="Diblokir" tone="hold" /> : 'Tidak ada'}</dd>
              </div>
              <div>
                <dt>Lot kemasan</dt>
                <dd className="num">{trace.pack.materialLot ?? '-'}</dd>
              </div>
              <div>
                <dt>Label dicetak</dt>
                <dd className="num">{trace.pack.printCount} kali</dd>
              </div>
            </dl>
          </section>
        ) : null}

        {trace?.load ? (
          <section className="card" aria-labelledby="batch-judul">
            <div className="card__title-row">
              <h2 id="batch-judul">Batch {trace.load.code}</h2>
              <CssdStatusTag status={trace.load.queueStatus} />
            </div>
            <p>
              {trace.load.setTemplate.name}, {trace.load.packages.length} paket.{' '}
              <Link href={`/cssd/batches/${trace.load.code}`}>Buka detail batch</Link>
            </p>
          </section>
        ) : null}

        {trace?.tray ? (
          <section className="card" aria-labelledby="tray-judul">
            <h2 id="tray-judul">Tray {trace.tray.code}</h2>
            <p>
              {trace.tray.setTemplate.name}, milik unit {trace.tray.homeUnit.code}.
            </p>
            <h3 className="subhead">Paket dari tray ini</h3>
            {trace.tray.packages.length === 0 ? (
              <p className="muted">Belum pernah dikemas.</p>
            ) : (
              <ul className="chips">
                {trace.tray.packages.map((item) => (
                  <li key={item.id} className="num">
                    <Link href={`/cssd/trace?code=${item.code}`}>{item.code}</Link>, {POSITION[item.position].toLowerCase()}
                  </li>
                ))}
              </ul>
            )}
            <h3 className="subhead">Kasus pemrosesan</h3>
            {trace.tray.cases.length === 0 ? (
              <p className="muted">Belum pernah diterima CSSD.</p>
            ) : (
              <ul className="chips">
                {trace.tray.cases.map((item) => (
                  <li key={item.id} className="num">
                    <Link href={`/cssd/trace?code=${item.code}`}>{item.code}</Link>, {CASE_STATUS[item.status].label.toLowerCase()}
                  </li>
                ))}
              </ul>
            )}
            <h3 className="subhead">Komponen hilang atau rusak</h3>
            {trace.tray.losses.length === 0 ? (
              <p className="muted">Tidak pernah tercatat kekurangan komponen.</p>
            ) : (
              <ul className="loss-list">
                {trace.tray.losses.map((loss) => (
                  <li key={loss.id}>
                    <span className="strong num">{loss.code}</span> {lossSummary(loss)}, kasus {loss.case.code},{' '}
                    {LOSS_ORIGIN[loss.origin].toLowerCase()}. {LOSS_STATUS[loss.status].label}
                    {loss.resolutionNote ? `: ${loss.resolutionNote}` : ''}.
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {trace?.found ? (
          <section className="card" aria-labelledby="kasus-judul">
            <h2 id="kasus-judul">Kasus {trace.found.code}</h2>
            <p>
              Tray {trace.found.tray.code}, {CASE_STATUS[trace.found.status].label.toLowerCase()}.{' '}
              {trace.found.status !== 'PACKAGED' ? <Link href="/cssd/receiving">Buka di Penerimaan</Link> : null}
            </p>
            {trace.found.manifestLine ? (
              <p className="muted">
                Dikirim unit lewat manifest {trace.found.manifestLine.manifest.code}
                {trace.found.manifestLine.declaredNote ? `: ${trace.found.manifestLine.declaredNote}` : ''}.
              </p>
            ) : null}
            <h3 className="subhead">Riwayat per komponen</h3>
            <ComponentHistory found={trace.found} />
          </section>
        ) : null}

        {found ? (
          <section className="card" aria-labelledby="riwayat-judul">
            <h2 id="riwayat-judul">Riwayat {code}</h2>
            <AuditTrail events={trace.audit} timeZone={actor.timeZone} labelledBy="riwayat-judul" />
          </section>
        ) : null}
      </div>
    </>
  );
}
