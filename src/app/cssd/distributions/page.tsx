import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { NoAccess } from '@/components/cssd/no-access';
import { PackagePicker } from '@/components/cssd/package-picker';
import { PageHeader } from '@/components/cssd/page-header';
import { Tag } from '@/components/cssd/status-tag';
import { formatDate, formatTime } from '@/lib/format';
import { LINE_OUTCOME, POSITION } from '@/lib/labels';
import { acknowledgeAction, dispatchAction, releaseReservationAction, reserveStockAction, usageAction } from '@/server/actions';
import { can, getActor } from '@/server/identity';
import { getDistributionData } from '@/server/pages';

export const metadata: Metadata = { title: 'Distribusi' };

export default async function DistributionsPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const actor = await getActor();
  if (!actor || !can(actor, 'handover:read')) return <NoAccess />;
  const { units, available, reserved, handovers, requests } = await getDistributionData(actor);
  // Dibuka dari halaman Permintaan: unit tujuan dan paket disaring sesuai permintaan itu.
  const requestCode = (await searchParams).request;
  const selectedRequest = requests.find((item) => item.code === requestCode) ?? null;
  // Paket untuk dikirim: tanpa permintaan dari stok bebas; dengan permintaan hanya yang sudah direservasi.
  const reservedForRequest = selectedRequest ? reserved.filter((item) => item.reservedRequestId === selectedRequest.id) : [];
  const reservable = selectedRequest ? available.filter((item) => item.setTemplateId === selectedRequest.setTemplateId) : available;
  const pickable = selectedRequest ? reservedForRequest : available;
  const canDispatch = can(actor, 'handover:create');
  const canAck = can(actor, 'handover:ack');
  const fmt = (date: Date) => `${formatDate(date.toISOString(), actor.timeZone)}, ${formatTime(date.toISOString(), actor.timeZone)}`;

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', canAck ? 'Terima paket' : 'Distribusi']}
        title={canAck ? 'Terima paket' : 'Distribusi'}
        description={
          canAck
            ? 'Konfirmasi setiap paket yang tiba di unit Anda, lalu catat penggunaannya.'
            : 'Kirim paket steril ke unit dan pantau konfirmasi penerimaan per paket.'
        }
      />
      <div className="stack">
        {canDispatch && selectedRequest ? (
          <section className="card" aria-labelledby="reservasi-judul">
            <h2 id="reservasi-judul">Reservasi paket untuk {selectedRequest.code}</h2>
            <p className="muted">
              Paket yang direservasi disisihkan untuk permintaan ini dan tidak muncul sebagai tersedia untuk permintaan lain. Kirim dari
              daftar reservasi di bawah.
            </p>
            {reservedForRequest.length === 0 ? (
              <p className="muted">Belum ada paket direservasi untuk permintaan ini.</p>
            ) : (
              <ul className="handover__lines">
                {reservedForRequest.map((item) => (
                  <li key={item.id} className="handover__line">
                    <span className="handover__package">
                      <span className="strong num">{item.code}</span>
                      <span className="muted">
                        {item.location?.name ?? 'Belum ditempatkan'}
                        {item.expiresAt ? `, kedaluwarsa ${formatDate(item.expiresAt.toISOString(), actor.timeZone)}` : ''}
                      </span>
                    </span>
                    <Tag label="Direservasi" tone="wait" />
                  </li>
                ))}
              </ul>
            )}
            {reservedForRequest.length > 0 ? (
              <ActionForm action={releaseReservationAction} className="button-row">
                <input type="hidden" name="requestCode" value={selectedRequest.code} />
                <input type="hidden" name="version" value={selectedRequest.version} />
                <SubmitButton variant="danger">Lepas semua reservasi</SubmitButton>
              </ActionForm>
            ) : null}
            {reservable.length === 0 ? (
              <p className="muted">Tidak ada paket {selectedRequest.setTemplate.name} yang bebas untuk direservasi.</p>
            ) : (
              <ActionForm action={reserveStockAction}>
                <input type="hidden" name="requestCode" value={selectedRequest.code} />
                <input type="hidden" name="version" value={selectedRequest.version} />
                <input type="hidden" name="destinationUnitId" value={selectedRequest.unitId} />
                <PackagePicker
                  legend={`Paket ${selectedRequest.setTemplate.name} yang bisa direservasi`}
                  columns={['Rak', 'Batch']}
                  rows={reservable.map((item) => ({
                    code: item.code,
                    setName: item.setTemplate?.name ?? '-',
                    details: [item.location?.name ?? 'Belum ditempatkan', item.load?.code ?? '-'],
                  }))}
                />
                <div className="form-actions">
                  <SubmitButton name="then" value="dispatch">
                    Reservasi dan kirim ke unit {selectedRequest.unit.code}
                  </SubmitButton>
                  <SubmitButton variant="secondary">Reservasi paket terpilih</SubmitButton>
                </div>
              </ActionForm>
            )}
          </section>
        ) : null}

        {canDispatch ? (
          <section className="card" aria-labelledby="kirim-judul">
            <h2 id="kirim-judul">Kirim paket ke unit</h2>
            {pickable.length === 0 ? (
              <p className="muted">
                {selectedRequest
                  ? 'Reservasi paket dulu di atas; pengiriman untuk permintaan memakai paket hasil reservasi.'
                  : 'Tidak ada paket tersedia. Paket bisa dikirim setelah batch-nya dilepas.'}
              </p>
            ) : (
              <ActionForm action={dispatchAction} key={selectedRequest?.code ?? 'bebas'}>
                {selectedRequest ? (
                  <p className="request-banner">
                    Memenuhi <span className="strong num">{selectedRequest.code}</span>: {selectedRequest.setTemplate.name}, sisa{' '}
                    {selectedRequest.quantity - selectedRequest.fulfilled} set untuk unit {selectedRequest.unit.code}.{' '}
                    {reservedForRequest.length} paket direservasi. <Link href="/cssd/distributions">Kirim tanpa permintaan</Link>
                  </p>
                ) : null}
                <input type="hidden" name="requestCode" value={selectedRequest?.code ?? ''} />
                <label className="field field--narrow">
                  <span>Unit tujuan</span>
                  <select name="destinationUnitId" required defaultValue={selectedRequest?.unitId ?? ''}>
                    <option value="" disabled>
                      Pilih unit
                    </option>
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.code}
                        {unit.name !== unit.code ? ` (${unit.name})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <PackagePicker
                  legend={selectedRequest ? `Paket ${selectedRequest.setTemplate.name} tersedia` : 'Paket tersedia'}
                  columns={['Rak', 'Batch']}
                  rows={pickable.map((item) => ({
                    code: item.code,
                    setName: item.setTemplate?.name ?? '-',
                    details: [item.location?.name ?? 'Belum ditempatkan', item.load?.code ?? '-'],
                    // Paket hasil reservasi permintaan ini sudah dipilih; tinggal kirim.
                    checked: selectedRequest !== null,
                  }))}
                />
                <div className="form-actions">
                  <SubmitButton>Catat pengiriman</SubmitButton>
                </div>
              </ActionForm>
            )}
          </section>
        ) : null}

        <section className="card" aria-labelledby="serah-judul">
          <h2 id="serah-judul">
            Serah terima {canAck ? 'untuk unit Anda' : 'terbaru'} ({handovers.length})
          </h2>
          {handovers.length === 0 ? (
            <p className="muted">
              Belum ada serah terima{canAck ? ' untuk unit Anda' : ''}.
              {canAck ? (
                <>
                  {' '}
                  Paket muncul di sini setelah CSSD mengirim. <Link href="/cssd/requests">Minta set steril</Link>
                </>
              ) : null}
            </p>
          ) : (
            <ul className="handover-list">
              {handovers.map((handover) => (
                <li key={handover.id} className="handover">
                  <div className="handover__head">
                    <span className="strong num">{handover.code}</span>
                    <span className="muted">
                      Ke {handover.destinationUnit.code}, dikirim {fmt(handover.dispatchedAt)}
                    </span>
                    <Tag
                      label={handover.completedAt ? 'Selesai dikonfirmasi' : 'Menunggu konfirmasi'}
                      tone={handover.completedAt ? 'pass' : 'wait'}
                    />
                  </div>
                  <ul className="handover__lines">
                    {handover.lines.map((line) => {
                      const outcome = LINE_OUTCOME[line.outcome];
                      return (
                        <li key={line.id} className="handover__line">
                          <span className="handover__package">
                            <span className="strong num">{line.package.code}</span>
                            <span className="muted">
                              {line.package.setTemplate?.name ?? '-'}, {POSITION[line.package.position].toLowerCase()}
                            </span>
                            {line.note ? <span className="muted">Catatan: {line.note}</span> : null}
                          </span>
                          {line.package.blocked ? (
                            <Tag label="Diblokir recall" tone="hold" />
                          ) : (
                            <Tag label={outcome.label} tone={outcome.tone} />
                          )}
                          {canAck && line.outcome === 'PENDING' && !line.package.blocked ? (
                            <ActionForm action={acknowledgeAction} className="inline-form">
                              <input type="hidden" name="handoverCode" value={handover.code} />
                              <input type="hidden" name="packageCode" value={line.package.code} />
                              <label className="field field--grow">
                                <span>Catatan (wajib bila ditolak)</span>
                                <input name="note" maxLength={200} />
                              </label>
                              <div className="inline-form__buttons">
                                <SubmitButton name="outcome" value="RECEIVED">
                                  Terima
                                </SubmitButton>
                                <SubmitButton name="outcome" value="REJECTED" variant="danger">
                                  Tolak
                                </SubmitButton>
                              </div>
                            </ActionForm>
                          ) : null}
                          {canAck && line.outcome === 'RECEIVED' && line.package.position === 'RECEIVED' && !line.package.blocked ? (
                            <ActionForm action={usageAction} className="button-row">
                              <input type="hidden" name="handoverCode" value={handover.code} />
                              <input type="hidden" name="packageCode" value={line.package.code} />
                              <SubmitButton variant="secondary">Catat digunakan</SubmitButton>
                            </ActionForm>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
