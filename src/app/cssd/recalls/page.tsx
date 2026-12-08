import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { NoAccess } from '@/components/cssd/no-access';
import { PageHeader } from '@/components/cssd/page-header';
import { Tag } from '@/components/cssd/status-tag';
import { formatDate, formatTime } from '@/lib/format';
import { POSITION, RECALL_UNIT_ACK } from '@/lib/labels';
import { acknowledgeRecallUnitAction } from '@/server/actions';
import { can, getActor } from '@/server/identity';
import { getRecalls, getUnitOpenRecalls } from '@/server/pages';

export const metadata: Metadata = { title: 'Recall' };

export default async function RecallsPage() {
  const actor = await getActor();
  const canTrace = actor ? can(actor, 'trace:read') : false;
  const canUnitAck = actor ? can(actor, 'recall:ack') : false;
  if (!actor || (!canTrace && !canUnitAck)) return <NoAccess />;

  // Tampilan khusus petugas unit: hanya recall terbuka yang mengenai paket di unitnya, tanpa identitas pasien.
  if (canUnitAck && !canTrace) {
    const unitRecalls = await getUnitOpenRecalls(actor);
    const fmt = (date: Date) => `${formatDate(date.toISOString(), actor.timeZone)}, ${formatTime(date.toISOString(), actor.timeZone)}`;
    return (
      <>
        <PageHeader
          actor={actor}
          crumbs={['SIMRS', 'CSSD', 'Recall']}
          title="Recall"
          description={`Peringatan recall terbuka untuk paket di unit ${actor.unitCode ?? ''}. Jangan gunakan paket terdampak; karantina dan kembalikan ke CSSD lalu konfirmasi per paket. Tanpa identitas pasien.`}
        />
        <div className="stack">
          {unitRecalls.length === 0 ? (
            <section className="card" aria-labelledby="recall-unit-judul">
              <h2 id="recall-unit-judul">Recall terbuka untuk unit {actor.unitCode} (0)</h2>
              <p className="muted">Tidak ada recall terbuka yang mengenai paket di unit Anda.</p>
            </section>
          ) : (
            unitRecalls.map((recall) => (
              <section key={recall.id} className="card card--alert" aria-labelledby={`recall-${recall.code}`}>
                <div className="card__title-row">
                  <h2 id={`recall-${recall.code}`} className="num">
                    Recall {recall.code} · Batch {recall.load.code}
                  </h2>
                  <Tag label="Recall terbuka" tone="hold" />
                </div>
                <p>
                  <span className="strong">Alasan recall:</span> {recall.reason}
                </p>
                <p className="muted">
                  Dibuka {fmt(recall.openedAt)}. Konfirmasi unit tercatat di layar recall CSSD, tetapi tidak menutup recall atau melepas
                  blokir paket.
                </p>
                <ul className="handover__lines">
                  {recall.items.map((item) => {
                    const ackMeta = item.unitAckStatus ? RECALL_UNIT_ACK[item.unitAckStatus] : null;
                    const requestedAction =
                      item.positionAtOpen === 'USED'
                        ? 'Paket tercatat sudah digunakan. Hubungi Supervisor CSSD dan tim PPI untuk tindak lanjut klinis (jangan catat identitas pasien di aplikasi), lalu konfirmasi bila ada instrumen yang dikarantina atau dikembalikan.'
                        : 'Jangan digunakan. Segera karantina paket ini dari stok unit, kembalikan ke CSSD, lalu konfirmasi di bawah.';
                    return (
                      <li key={item.id} className="handover__line">
                        <span className="handover__package">
                          <span className="strong num">
                            {item.package.code} · {item.package.setTemplate?.name ?? '-'}
                          </span>
                          <span className="muted">Status saat recall: {POSITION[item.positionAtOpen].toLowerCase()}</span>
                          <span>
                            <span className="strong">Tindakan diminta:</span> {requestedAction}
                          </span>
                          {ackMeta ? (
                            <span className="muted">
                              Dikonfirmasi {ackMeta.label.toLowerCase()}
                              {item.unitAckByName ? ` oleh ${item.unitAckByName}` : ''}
                              {item.unitAckAt ? ` pada ${fmt(item.unitAckAt)}` : ''}
                              {item.unitAckNote ? ` · Catatan: ${item.unitAckNote}` : ''}
                            </span>
                          ) : null}
                        </span>
                        {ackMeta ? <Tag label={ackMeta.label} tone={ackMeta.tone} /> : <Tag label="Belum dikonfirmasi unit" tone="hold" />}
                        {item.unitAckStatus !== 'RETURNED' ? (
                          <ActionForm action={acknowledgeRecallUnitAction} className="inline-form">
                            <input type="hidden" name="recallCode" value={recall.code} />
                            <input type="hidden" name="packageCode" value={item.package.code} />
                            <input type="hidden" name="version" value={item.version} />
                            <label className="field field--grow">
                              <span>Catatan unit (opsional, tanpa identitas pasien)</span>
                              <input name="note" maxLength={200} defaultValue={item.unitAckNote ?? ''} />
                            </label>
                            <div className="inline-form__buttons">
                              {item.unitAckStatus === null ? (
                                <SubmitButton name="action" value="QUARANTINED" variant="secondary">
                                  Sudah dikarantina
                                </SubmitButton>
                              ) : null}
                              <SubmitButton name="action" value="RETURNED">
                                Sudah dikembalikan
                              </SubmitButton>
                            </div>
                          </ActionForm>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      </>
    );
  }

  const recalls = await getRecalls(actor);

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', 'Recall']}
        title="Recall"
        description="Penarikan paket per batch, tindak lanjut per paket, dan penutupan dengan CAPA."
      />
      <section className="card" aria-labelledby="recall-judul">
        <h2 id="recall-judul">Daftar recall ({recalls.length})</h2>
        {recalls.length === 0 ? (
          <p className="muted">Belum ada recall. Supervisor membuka recall dari halaman detail batch yang siklusnya sudah selesai.</p>
        ) : (
          <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="recall-judul">
            <table className="plain-table">
              <thead>
                <tr>
                  <th scope="col">Recall</th>
                  <th scope="col">Batch</th>
                  <th scope="col">Sebab</th>
                  <th scope="col">Tindak lanjut</th>
                  <th scope="col">Dibuka</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {recalls.map((recall) => {
                  const done = recall.items.filter((item) => item.status !== 'IDENTIFIED').length;
                  return (
                    <tr key={recall.id}>
                      <th scope="row" className="num">
                        <Link href={`/cssd/recalls/${recall.code}`}>{recall.code}</Link>
                      </th>
                      <td className="num">
                        <Link href={`/cssd/batches/${recall.load.code}`}>{recall.load.code}</Link>
                      </td>
                      <td>{recall.reason}</td>
                      <td className="num">
                        {done} dari {recall.items.length} paket
                      </td>
                      <td className="num">{formatDate(recall.openedAt.toISOString(), actor.timeZone)}</td>
                      <td>{recall.status === 'OPEN' ? <Tag label="Terbuka" tone="hold" /> : <Tag label="Ditutup" tone="pass" />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
