import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { NoAccess } from '@/components/cssd/no-access';
import { PageHeader } from '@/components/cssd/page-header';
import { Tag } from '@/components/cssd/status-tag';
import { formatDate, formatTime } from '@/lib/format';
import { LOSS_ORIGIN, LOSS_STATUS, lossSummary } from '@/lib/labels';
import { requestReplacementAction, resolveLossAction } from '@/server/actions';
import { can, getActor } from '@/server/identity';
import { getLossesData } from '@/server/pages';

export const metadata: Metadata = { title: 'Instrumen hilang' };

type Loss = Awaited<ReturnType<typeof getLossesData>>['losses'][number];

/** Tindak lanjut supervisor untuk satu kekurangan yang belum selesai. */
function LossActions({ loss }: { loss: Loss }) {
  const hidden = (
    <>
      <input type="hidden" name="lossCode" value={loss.code} />
      <input type="hidden" name="version" value={loss.version} />
    </>
  );
  return (
    <div className="stack">
      {loss.status === 'REPORTED' ? (
        <ActionForm action={requestReplacementAction} className="inline-form">
          {hidden}
          <label className="field field--grow">
            <span>Nomor pengajuan pengadaan (opsional)</span>
            <input name="requestRef" maxLength={80} autoComplete="off" aria-label={`Nomor pengajuan ${loss.code}`} />
          </label>
          <div className="inline-form__buttons">
            <SubmitButton variant="secondary">Ajukan pengadaan</SubmitButton>
          </div>
        </ActionForm>
      ) : null}
      <ActionForm action={resolveLossAction} className="inline-form">
        {hidden}
        <label className="field field--grow">
          <span>Asal pengganti, atau tempat ditemukan (wajib)</span>
          <input
            name="note"
            required
            minLength={3}
            maxLength={300}
            autoComplete="off"
            aria-label={`Keterangan penyelesaian ${loss.code}`}
            placeholder="Misalnya: stok cadangan CSSD, atau BAST pengadaan no. 12"
          />
        </label>
        <div className="inline-form__buttons">
          <SubmitButton name="outcome" value="REPLACED">
            Sudah diganti
          </SubmitButton>
          <SubmitButton name="outcome" value="FOUND" variant="secondary">
            Ditemukan
          </SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}

export default async function LossesPage({ searchParams }: { searchParams: Promise<{ tampil?: string | string[] }> }) {
  const actor = await getActor();
  if (!actor || !can(actor, 'loss:read')) return <NoAccess />;
  const canManage = can(actor, 'loss:manage');
  const showAll = (await searchParams).tampil === 'semua';
  const { losses, procurement, openCount } = await getLossesData(actor, { open: !showAll });
  const fmt = (date: Date) => `${formatDate(date.toISOString(), actor.timeZone)}, ${formatTime(date.toISOString(), actor.timeZone)}`;

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', 'Instrumen hilang']}
        title="Instrumen hilang dan rusak"
        description="Kekurangan komponen yang ditemukan saat inspeksi, per tray dan unit asal. Tray ditahan sampai komponennya diganti atau ditemukan."
      />

      <div className="stack">
        <section className="card" aria-labelledby="pengadaan-judul">
          <div className="card__title-row">
            <h2 id="pengadaan-judul">Kebutuhan pengadaan ({procurement.length} jenis komponen)</h2>
            <a className="button button--secondary" href="/api/v1/cssd/exports?kind=losses">
              <DownloadSimpleIcon aria-hidden size={16} weight="bold" />
              Unduh CSV
            </a>
          </div>
          {procurement.length === 0 ? (
            <p className="muted">Tidak ada kekurangan yang menunggu penggantian.</p>
          ) : (
            <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="pengadaan-judul">
              <table className="plain-table">
                <thead>
                  <tr>
                    <th scope="col">Set</th>
                    <th scope="col">Komponen</th>
                    <th scope="col" className="num">
                      Dibutuhkan
                    </th>
                    <th scope="col" className="num">
                      Sudah diajukan
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {procurement.map((row) => (
                    <tr key={`${row.setName}|${row.name}`}>
                      <td>{row.setName}</td>
                      <th scope="row">{row.name}</th>
                      <td className="num">{row.quantity}</td>
                      <td className="num">{row.requested}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="kekurangan-judul">
          <nav className="tabs admin-tabs" aria-label="Tampilan kekurangan">
            <ul>
              <li>
                <Link
                  href="/cssd/losses"
                  className={showAll ? 'tabs__link' : 'tabs__link tabs__link--active'}
                  aria-current={showAll ? undefined : 'page'}
                >
                  Belum selesai <span className="tabs__count num">{openCount}</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/cssd/losses?tampil=semua"
                  className={showAll ? 'tabs__link tabs__link--active' : 'tabs__link'}
                  aria-current={showAll ? 'page' : undefined}
                >
                  Semua
                </Link>
              </li>
            </ul>
          </nav>
          <h2 id="kekurangan-judul">
            {showAll ? 'Semua kekurangan' : 'Kekurangan belum selesai'} ({losses.length})
          </h2>
          {losses.length === 0 ? (
            <p className="muted">
              {showAll
                ? 'Belum ada kekurangan tercatat. Kekurangan muncul di sini saat inspeksi menemukan komponen hilang atau rusak.'
                : 'Semua kekurangan sudah selesai.'}
            </p>
          ) : (
            <ul className="admin-list">
              {losses.map((loss) => {
                const open = loss.status === 'REPORTED' || loss.status === 'REQUESTED';
                return (
                  <li key={loss.id} className="admin-row">
                    <div className="admin-row__head">
                      <span className="strong num">{loss.code}</span>
                      <span className="strong">{lossSummary(loss)}</span>
                      <span className="muted">
                        {loss.setTemplate.name}, tray {loss.tray.code}, unit {loss.unit.code}, kasus {loss.case.code}.{' '}
                        {LOSS_ORIGIN[loss.origin]}, {fmt(loss.reportedAt)}. Catatan: {loss.note}
                        {loss.requestRef ? `. Pengajuan ${loss.requestRef}` : ''}
                        {loss.resolutionNote ? `. Penyelesaian: ${loss.resolutionNote}` : ''}
                      </span>
                      <span className="admin-row__tags">
                        <Tag label={LOSS_STATUS[loss.status].label} tone={LOSS_STATUS[loss.status].tone} />
                      </span>
                    </div>
                    <p className="muted">
                      Riwayat: <Link href={`/cssd/trace?code=${loss.tray.code}`}>tray {loss.tray.code}</Link>,{' '}
                      <Link href={`/cssd/trace?code=${loss.case.code}`}>kasus {loss.case.code}</Link>
                    </p>
                    {open && canManage ? <LossActions loss={loss} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
