import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { BackdateFields } from '@/components/cssd/backdate-fields';
import { NoAccess } from '@/components/cssd/no-access';
import { PackagePicker } from '@/components/cssd/package-picker';
import { PageHeader } from '@/components/cssd/page-header';
import { BowieDickStatusTag, CssdStatusTag, StepOutcomeTag } from '@/components/cssd/status-tag';
import { METHOD_LABEL, formatDate, formatTime } from '@/lib/format';
import { bowieDickAction, createLoadAction } from '@/server/actions';
import { can, getActor } from '@/server/identity';
import { getBatchesData } from '@/server/pages';
import { toFacilityLocal } from '@/server/time';

export const metadata: Metadata = { title: 'Batch & Mutu' };

export default async function BatchesPage() {
  const actor = await getActor();
  if (!actor || !can(actor, 'batch:read')) return <NoAccess />;
  const now = new Date();
  const { devices, readyPackages, activeLoads, bowieDick } = await getBatchesData(actor, now);
  const canLoad = can(actor, 'load:manage');
  const canRecordEvidence = can(actor, 'evidence:record');
  const usable = devices.filter((device) => device.status === 'ACTIVE');
  const nowLocal = toFacilityLocal(now, actor.timeZone);
  const fmt = (date: Date) => `${formatDate(date.toISOString(), actor.timeZone)}, ${formatTime(date.toISOString(), actor.timeZone)}`;

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', 'Batch & Mutu']}
        title="Batch & Mutu"
        description="Susun muatan mesin, jalankan siklus, catat bukti pemantauan, lalu putuskan pelepasan."
      />

      <div className="stack">
        <section className="card" aria-labelledby="bowie-dick-judul">
          <h2 id="bowie-dick-judul">Uji Bowie-Dick harian</h2>
          <p className="muted">
            Mesin uap yang ditandai wajib oleh rumah sakit harus lulus uji Bowie-Dick pada hari berjalan (zona {actor.timeZone}) sebelum
            memulai siklus.
          </p>
          {bowieDick.devices.length === 0 ? (
            <p className="muted">
              Belum ada mesin uap yang ditandai wajib uji Bowie-Dick harian. Admin dapat mengaturnya di Master, Unit, rak, mesin.
            </p>
          ) : (
            <ul className="admin-list">
              {bowieDick.devices.map((item) => (
                <li key={item.deviceId} className="handover__line">
                  <span className="handover__package">
                    <span className="strong num">{item.deviceCode}</span>
                    <span className="muted">
                      {item.deviceName}
                      {item.deviceStatus !== 'ACTIVE' ? ' · Tidak layak pakai' : ''}
                    </span>
                    {item.latestToday ? (
                      <span className="muted num">
                        Terakhir pukul {formatTime(item.latestToday.occurredAt.toISOString(), actor.timeZone)} oleh{' '}
                        {item.latestToday.recordedByName}
                        {item.latestToday.note ? ` — ${item.latestToday.note}` : ''}
                        {item.latestToday.backdateReason ? ` (dicatat mundur: ${item.latestToday.backdateReason})` : ''}
                      </span>
                    ) : null}
                  </span>
                  <BowieDickStatusTag status={item.todayStatus} />
                  {canRecordEvidence && item.deviceStatus === 'ACTIVE' ? (
                    <ActionForm action={bowieDickAction} className="inline-form">
                      <input type="hidden" name="deviceId" value={item.deviceId} />
                      <label className="field field--grow">
                        <span>Catatan uji (wajib bila gagal)</span>
                        <input name="note" maxLength={500} placeholder="Contoh: pola perubahan warna indikator seragam" />
                      </label>
                      <div className="inline-form__buttons">
                        <SubmitButton name="outcome" value="PASS" variant="secondary">
                          Catat lulus
                        </SubmitButton>
                        <SubmitButton name="outcome" value="FAIL" variant="danger">
                          Catat gagal
                        </SubmitButton>
                      </div>
                      <BackdateFields max={nowLocal} />
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {bowieDick.history.length > 0 ? (
            <>
              <h3 id="riwayat-bowie-dick-judul">Riwayat uji Bowie-Dick</h3>
              <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="riwayat-bowie-dick-judul">
                <table className="plain-table">
                  <thead>
                    <tr>
                      <th scope="col">Waktu uji</th>
                      <th scope="col">Mesin</th>
                      <th scope="col">Hasil</th>
                      <th scope="col">Pelaku</th>
                      <th scope="col">Catatan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bowieDick.history.map((row) => (
                      <tr key={row.id}>
                        <td className="num nowrap">{fmt(row.occurredAt)}</td>
                        <th scope="row" className="num">
                          {row.deviceCode}
                        </th>
                        <td>
                          <StepOutcomeTag outcome={row.outcome} />
                        </td>
                        <td>{row.recordedByName}</td>
                        <td>
                          {row.note ?? '-'}
                          {row.backdateReason ? ` (dicatat mundur: ${row.backdateReason})` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>

        {canLoad ? (
          <section className="card" aria-labelledby="muat-judul">
            <h2 id="muat-judul">Susun muatan</h2>
            {readyPackages.length === 0 ? (
              <p className="muted">Belum ada paket siap muat. Paket muncul di sini setelah dikemas di Penerimaan.</p>
            ) : usable.length === 0 ? (
              <p className="hint-hold">Semua mesin sedang tidak layak pakai. Hubungi teknisi atau supervisor.</p>
            ) : (
              <ActionForm action={createLoadAction}>
                <label className="field field--narrow">
                  <span>Mesin</span>
                  <select name="deviceId" required defaultValue="">
                    <option value="" disabled>
                      Pilih mesin
                    </option>
                    {devices.map((device) => (
                      <option key={device.id} value={device.id} disabled={device.status !== 'ACTIVE'}>
                        {device.code} ({METHOD_LABEL[device.method]}){device.status !== 'ACTIVE' ? ', tidak layak pakai' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <PackagePicker
                  legend="Paket yang dimuat"
                  columns={['Tray', 'Lot kemasan']}
                  rows={readyPackages.map((item) => ({
                    code: item.code,
                    setName: item.setTemplate?.name ?? '-',
                    details: [item.tray?.code ?? '-', item.materialLot ?? '-'],
                  }))}
                />
                <div className="form-actions">
                  <SubmitButton>Susun muatan</SubmitButton>
                </div>
              </ActionForm>
            )}
          </section>
        ) : null}

        <section className="card" aria-labelledby="aktif-judul">
          <h2 id="aktif-judul">Batch berjalan dan menunggu keputusan ({activeLoads.length})</h2>
          {activeLoads.length === 0 ? (
            <p className="muted">Tidak ada batch yang sedang berjalan atau menunggu keputusan mutu.</p>
          ) : (
            <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="aktif-judul">
              <table className="plain-table">
                <thead>
                  <tr>
                    <th scope="col">Batch</th>
                    <th scope="col">Set utama</th>
                    <th scope="col">Paket</th>
                    <th scope="col">Mesin</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLoads.map((load) => (
                    <tr key={load.id}>
                      <th scope="row">
                        <Link className="strong num" href={`/cssd/batches/${load.code}`}>
                          {load.code}
                        </Link>
                      </th>
                      <td>{load.setTemplate.name}</td>
                      <td className="num">{load.setCount}</td>
                      <td className="num">{load.device?.code ?? '-'}</td>
                      <td>
                        <CssdStatusTag status={load.queueStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
