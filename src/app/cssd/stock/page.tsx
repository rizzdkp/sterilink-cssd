import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { NoAccess } from '@/components/cssd/no-access';
import { PackagePicker } from '@/components/cssd/package-picker';
import { PageHeader } from '@/components/cssd/page-header';
import { Tag } from '@/components/cssd/status-tag';
import { formatDate } from '@/lib/format';
import { POSITION, QUALITY } from '@/lib/labels';
import { moveStockAction, pullExpiredAction } from '@/server/actions';
import { can, getActor } from '@/server/identity';
import { getStockData } from '@/server/pages';
import { facilityDaysUntil } from '@/server/time';

export const metadata: Metadata = { title: 'Stok Steril' };

type Row = Awaited<ReturnType<typeof getStockData>>['available'][number] & {
  reservedRequest?: { code: string; unit: { code: string } } | null;
};

function PackageTable({
  rows,
  id,
  timeZone,
  now,
  expiryWarningDays,
  showStatus,
  showReservation,
}: {
  rows: Row[];
  id: string;
  timeZone: string;
  // Waktu pengambilan data, agar sisa hari konsisten dengan filter kedaluwarsa.
  now: number;
  expiryWarningDays: number | null;
  showStatus?: boolean;
  showReservation?: boolean;
}) {
  const nowDate = new Date(now);
  return (
    <div className="scroll-x" tabIndex={0} role="region" aria-labelledby={id}>
      <table className="plain-table">
        <thead>
          <tr>
            <th scope="col">Paket</th>
            <th scope="col">Set</th>
            <th scope="col">Batch</th>
            <th scope="col">Lokasi</th>
            <th scope="col">Kedaluwarsa</th>
            {showReservation ? <th scope="col">Reservasi</th> : null}
            {showStatus ? <th scope="col">Status</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => {
            const quality = QUALITY[item.qualityStatus];
            const isExpired = item.expiresAt ? item.expiresAt.getTime() <= now : false;
            const daysLeft = item.expiresAt && !isExpired ? facilityDaysUntil(item.expiresAt, nowDate, timeZone) : null;
            const warnSoon = expiryWarningDays !== null && daysLeft !== null && daysLeft >= 0 && daysLeft <= expiryWarningDays;
            return (
              <tr key={item.id}>
                <th scope="row" className="num">
                  <Link href={`/cssd/trace?code=${item.code}`}>{item.code}</Link>
                </th>
                <td>{item.setTemplate?.name ?? '-'}</td>
                <td className="num">{item.load ? <Link href={`/cssd/batches/${item.load.code}`}>{item.load.code}</Link> : '-'}</td>
                <td>
                  {item.location?.name ?? (item.position === 'AVAILABLE' ? 'Belum ditempatkan' : POSITION[item.position])}
                  {item.position === 'DISPATCHED' && item.destinationUnit ? ` ke ${item.destinationUnit.code}` : ''}
                </td>
                <td className="num">
                  {item.expiresAt ? formatDate(item.expiresAt.toISOString(), timeZone) : '-'}
                  {warnSoon ? (
                    <>
                      {' '}
                      <Tag label={daysLeft === 0 ? 'Kedaluwarsa hari ini' : `Kedaluwarsa dalam ${daysLeft} hari`} tone="wait" />
                    </>
                  ) : null}
                  {isExpired ? (
                    <>
                      {' '}
                      <Tag label="Kedaluwarsa" tone="hold" />
                    </>
                  ) : null}
                </td>
                {showReservation ? (
                  <td>
                    {item.reservedRequest ? (
                      <span className="strong num">
                        {item.reservedRequest.code} ({item.reservedRequest.unit.code})
                      </span>
                    ) : (
                      '-'
                    )}
                  </td>
                ) : null}
                {showStatus ? (
                  <td>{item.blocked ? <Tag label="Diblokir recall" tone="hold" /> : <Tag label={quality.label} tone={quality.tone} />}</td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function StockPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const actor = await getActor();
  if (!actor || !can(actor, 'stock:read')) return <NoAccess />;
  const [{ available, expiringSoon, reserved, expired, held, returned, locations, expiryWarningDays, asOf }, params] = await Promise.all([
    getStockData(actor),
    searchParams,
  ]);
  const canManage = can(actor, 'stock:manage');
  const canMaster = can(actor, 'master:manage');
  const onlyExpiring = params.filter === 'expiring';
  const visibleAvailable = onlyExpiring && expiryWarningDays !== null ? expiringSoon : available;

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', 'Stok Steril']}
        title="Stok Steril"
        description="Paket yang dilepas, belum kedaluwarsa dan tidak diblokir. Paket yang paling cepat kedaluwarsa tampil paling atas."
      />
      <div className="stack">
        {expired.length > 0 ? (
          <section className="card card--alert" aria-labelledby="kedaluwarsa-judul">
            <h2 id="kedaluwarsa-judul">Kedaluwarsa di rak ({expired.length})</h2>
            <p>Paket ini tidak bisa dikirim. Tarik dari rak lalu terima tray-nya sebagai kasus baru untuk diproses ulang.</p>
            <PackageTable
              rows={expired}
              id="kedaluwarsa-judul"
              timeZone={actor.timeZone}
              now={asOf}
              expiryWarningDays={expiryWarningDays}
            />
            {canManage ? (
              <ActionForm action={pullExpiredAction} className="button-row">
                <SubmitButton variant="danger">Tarik {expired.length} paket kedaluwarsa</SubmitButton>
              </ActionForm>
            ) : null}
          </section>
        ) : null}

        <section className="card" aria-labelledby="tersedia-judul">
          <h2 id="tersedia-judul">Tersedia untuk distribusi ({available.length})</h2>
          {expiryWarningDays === null ? (
            <p className="muted">
              Ambang peringatan kedaluwarsa belum diisi.{' '}
              {canMaster ? (
                <Link href="/cssd/admin">Atur ambang peringatan kedaluwarsa di Master</Link>
              ) : (
                'Atur ambang peringatan kedaluwarsa di Master'
              )}{' '}
              agar paket yang segera kedaluwarsa ditandai.
            </p>
          ) : (
            <>
              <nav className="tabs" aria-label="Filter stok tersedia">
                <ul>
                  <li>
                    <Link
                      href="/cssd/stock"
                      className={`tabs__link${!onlyExpiring ? ' tabs__link--active' : ''}`}
                      aria-current={!onlyExpiring ? 'page' : undefined}
                    >
                      Semua tersedia <span className="tabs__count">{available.length}</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/cssd/stock?filter=expiring"
                      className={`tabs__link${onlyExpiring ? ' tabs__link--active' : ''}`}
                      aria-current={onlyExpiring ? 'page' : undefined}
                    >
                      Segera kedaluwarsa <span className="tabs__count">{expiringSoon.length}</span>
                    </Link>
                  </li>
                </ul>
              </nav>
              <p className="muted subhead">
                Ambang peringatan: {expiryWarningDays} hari (zona {actor.timeZone}). Paket yang paling cepat kedaluwarsa tampil paling atas.
              </p>
            </>
          )}
          {onlyExpiring && expiryWarningDays === null ? (
            <p className="button-row">
              <Link className="button button--secondary" href="/cssd/stock">
                Lihat semua stok tersedia
              </Link>
            </p>
          ) : onlyExpiring && expiringSoon.length === 0 ? (
            <p className="muted">Tidak ada paket tersedia yang kedaluwarsa dalam {expiryWarningDays} hari ke depan.</p>
          ) : available.length === 0 ? (
            <p className="muted">Belum ada paket tersedia. Paket masuk stok setelah batch-nya dilepas di Batch & Mutu.</p>
          ) : (
            <PackageTable
              rows={visibleAvailable}
              id="tersedia-judul"
              timeZone={actor.timeZone}
              now={asOf}
              expiryWarningDays={expiryWarningDays}
            />
          )}
        </section>

        {reserved.length > 0 ? (
          <section className="card" aria-labelledby="reservasi-judul">
            <h2 id="reservasi-judul">Direservasi untuk permintaan ({reserved.length})</h2>
            <p className="muted">
              Paket ini disisihkan untuk satu permintaan dan tidak bisa diambil permintaan lain. Reservasi lepas bila permintaan dibatalkan
              atau dilepas di Distribusi.
            </p>
            <PackageTable
              rows={reserved}
              id="reservasi-judul"
              timeZone={actor.timeZone}
              now={asOf}
              expiryWarningDays={expiryWarningDays}
              showReservation
            />
          </section>
        ) : null}

        {canManage && available.length > 0 ? (
          <section className="card" aria-labelledby="pindah-judul">
            <h2 id="pindah-judul">Tempatkan atau pindah rak</h2>
            {locations.length === 0 ? (
              <p className="hint-hold">Belum ada rak aktif. Minta admin menambahkan rak di Master.</p>
            ) : (
              <ActionForm action={moveStockAction}>
                <label className="field field--narrow">
                  <span>Rak tujuan</span>
                  <select name="locationId" required defaultValue="">
                    <option value="" disabled>
                      Pilih rak
                    </option>
                    {locations.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.code}, {location.name}
                      </option>
                    ))}
                  </select>
                </label>
                <PackagePicker
                  legend="Paket yang dipindah"
                  columns={['Lokasi sekarang', 'Kedaluwarsa']}
                  rows={available.map((item) => ({
                    code: item.code,
                    setName: item.setTemplate?.name ?? '-',
                    details: [
                      item.location?.name ?? 'Belum ditempatkan',
                      item.expiresAt ? formatDate(item.expiresAt.toISOString(), actor.timeZone) : '-',
                    ],
                  }))}
                />
                <div className="form-actions">
                  <SubmitButton>Pindahkan</SubmitButton>
                </div>
              </ActionForm>
            )}
          </section>
        ) : null}

        <section className="card" aria-labelledby="tahan-judul">
          <h2 id="tahan-judul">Ditahan atau diblokir ({held.length})</h2>
          {held.length === 0 ? (
            <p className="muted">Tidak ada paket yang ditahan atau diblokir recall.</p>
          ) : (
            <PackageTable
              rows={held}
              id="tahan-judul"
              timeZone={actor.timeZone}
              now={asOf}
              expiryWarningDays={expiryWarningDays}
              showStatus
            />
          )}
        </section>

        <section className="card" aria-labelledby="kembali-judul">
          <h2 id="kembali-judul">Kembali ke CSSD ({returned.length})</h2>
          {returned.length === 0 ? (
            <p className="muted">
              Tidak ada paket yang kembali. Paket retur tidak otomatis tersedia lagi; terima tray-nya sebagai kasus baru.
            </p>
          ) : (
            <PackageTable
              rows={returned}
              id="kembali-judul"
              timeZone={actor.timeZone}
              now={asOf}
              expiryWarningDays={expiryWarningDays}
              showStatus
            />
          )}
        </section>
      </div>
    </>
  );
}
