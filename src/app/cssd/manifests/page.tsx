import type { Metadata } from 'next';
import { ActionForm, SubmitButton } from '@/components/cssd/action-form';
import { BackdateFields } from '@/components/cssd/backdate-fields';
import { NoAccess } from '@/components/cssd/no-access';
import { PageHeader } from '@/components/cssd/page-header';
import { Tag } from '@/components/cssd/status-tag';
import { formatDate, formatTime } from '@/lib/format';
import { MANIFEST_LINE, MANIFEST_STATUS } from '@/lib/labels';
import { closeManifestLineAction, createReturnManifestAction, receiveManifestLineAction } from '@/server/actions';
import { can, getActor } from '@/server/identity';
import { getManifest, getOpenManifests, getUnitManifestsData } from '@/server/pages';
import { toFacilityLocal } from '@/server/time';

export const metadata: Metadata = { title: 'Manifest retur' };

type UnitData = Awaited<ReturnType<typeof getUnitManifestsData>>;
type ManifestDetail = NonNullable<Awaited<ReturnType<typeof getManifest>>>;
type ManifestLine = ManifestDetail['lines'][number];

/**
 * Formulir unit: centang tray kotor yang dikirim. Isi per komponen terisi dari isi set
 * yang berlaku; unit cukup mengubah komponen yang kurang dan menulis keterangannya.
 * Rincian ini menjadi dasar pelacakan bila nanti ada instrumen yang hilang.
 */
function CreateManifest({ trays }: { trays: UnitData['trays'] }) {
  return (
    <ActionForm action={createReturnManifestAction}>
      <fieldset className="picker">
        <legend>Tray di unit Anda</legend>
        <div className="picker__scroll" tabIndex={0} role="region" aria-label="Tray yang dikembalikan">
          <table className="picker__table">
            <thead>
              <tr>
                <th scope="col" className="picker__check">
                  <span className="visually-hidden">Kirim</span>
                </th>
                <th scope="col">Tray</th>
                <th scope="col">Set</th>
                <th scope="col">Isi komponen</th>
              </tr>
            </thead>
            <tbody>
              {trays.map((tray) => {
                const id = `tray-${tray.code}`;
                const components = tray.setTemplate.recipes[0]?.components ?? [];
                return (
                  <tr key={tray.id}>
                    <td className="picker__check">
                      <input id={id} type="checkbox" name="trayCode" value={tray.code} aria-label={`Kirim ${tray.code}`} />
                    </td>
                    <th scope="row">
                      <label htmlFor={id} className="strong num">
                        {tray.code}
                      </label>
                    </th>
                    <td>
                      <label htmlFor={id}>{tray.setTemplate.name}</label>
                    </td>
                    <td>
                      {components.length === 0 ? (
                        <span className="muted">Isi set belum diatur admin</span>
                      ) : (
                        <details className="admin-row__edit declare">
                          <summary>{tray.expectedCount} komponen, lengkap. Ubah bila ada yang kurang</summary>
                          <div className="declare__grid">
                            {components.map((component) => (
                              <label key={component.id} className="field">
                                <span>
                                  {component.name} (isi {component.quantity})
                                </span>
                                <input
                                  name={`declared-${tray.code}-${component.id}`}
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  max={component.quantity}
                                  defaultValue={component.quantity}
                                  aria-label={`Jumlah ${component.name} di ${tray.code}`}
                                />
                              </label>
                            ))}
                          </div>
                          <label className="field">
                            <span>Keterangan bila ada yang kurang (wajib bila kurang)</span>
                            <input
                              name={`declaredNote-${tray.code}`}
                              maxLength={300}
                              autoComplete="off"
                              aria-label={`Keterangan kurang ${tray.code}`}
                              placeholder="Misalnya: tertinggal di kamar operasi 3"
                            />
                          </label>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </fieldset>
      <label className="field field--wide">
        <span>Catatan untuk CSSD (opsional)</span>
        <input name="note" maxLength={300} autoComplete="off" />
      </label>
      <div className="form-actions">
        <SubmitButton>Kirim tray terpilih ke CSSD</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** Komponen yang dinyatakan kurang oleh unit, misalnya "Needle holder kurang 1". */
function shortText(line: { components: { name: string; expected: number; declared: number }[]; declaredNote: string | null }) {
  const short = line.components.filter((item) => item.declared < item.expected);
  if (short.length === 0) return null;
  return `Unit menyatakan kurang: ${short.map((item) => `${item.name} ${item.expected - item.declared}`).join(', ')}${line.declaredNote ? ` (${line.declaredNote})` : ''}.`;
}

/** Baris satu manifest terbuka: terima tray, atau tutup karena tidak tiba. */
function ReceiveLine({ manifest, line, timeZone }: { manifest: ManifestDetail; line: ManifestLine; timeZone: string }) {
  const hidden = (
    <>
      <input type="hidden" name="manifestCode" value={manifest.code} />
      <input type="hidden" name="trayCode" value={line.tray.code} />
      <input type="hidden" name="version" value={manifest.version} />
    </>
  );
  if (line.outcome !== 'PENDING') {
    const meta = MANIFEST_LINE[line.outcome];
    return (
      <div className="inline-form">
        <p className="muted">
          {line.note ? `${meta.label}: ${line.note}` : meta.label}
          {line.closedAt ? `, ${formatDate(line.closedAt.toISOString(), timeZone)}` : ''}
        </p>
      </div>
    );
  }
  return (
    <div className="stack">
      <ActionForm action={receiveManifestLineAction} className="inline-form">
        {hidden}
        <label className="field">
          <span>Jumlah aktual</span>
          <input
            name="actualCount"
            type="number"
            inputMode="numeric"
            min={0}
            max={999}
            defaultValue={line.declaredCount}
            required
            aria-label={`Jumlah aktual ${line.tray.code}`}
          />
        </label>
        <label className="field field--grow">
          <span>Kondisi dan selisih (wajib bila jumlah berbeda)</span>
          <input name="conditionNote" maxLength={200} autoComplete="off" aria-label={`Kondisi ${line.tray.code}`} />
        </label>
        <div className="inline-form__buttons">
          <SubmitButton>Terima tray</SubmitButton>
        </div>
      </ActionForm>
      <details className="admin-row__edit">
        <summary>Catat mundur</summary>
        <ActionForm action={receiveManifestLineAction} className="inline-form">
          {hidden}
          <input type="hidden" name="actualCount" value={line.declaredCount} />
          <label className="field field--grow">
            <span>Catatan</span>
            <input name="conditionNote" maxLength={200} autoComplete="off" />
          </label>
          <div className="field--wide">
            <BackdateFields max={toFacilityLocal(new Date(), timeZone)} />
          </div>
          <div className="inline-form__buttons">
            <SubmitButton variant="secondary">Terima dengan waktu kejadian</SubmitButton>
          </div>
        </ActionForm>
      </details>
      <ActionForm action={closeManifestLineAction} className="inline-form">
        {hidden}
        <label className="field field--grow">
          <span>Alasan tray tidak tiba (wajib)</span>
          <input name="note" required minLength={3} maxLength={200} autoComplete="off" aria-label={`Alasan ${line.tray.code} tidak tiba`} />
        </label>
        <div className="inline-form__buttons">
          <SubmitButton variant="danger">Tray tidak tiba</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}

export default async function ManifestsPage() {
  const actor = await getActor();
  const canCreate = actor ? can(actor, 'manifest:create') : false;
  const canReceive = actor ? can(actor, 'case:receive') : false;
  if (!actor || !(canCreate || canReceive)) return <NoAccess />;

  const unit = canCreate ? await getUnitManifestsData(actor) : null;
  const open = canReceive ? await Promise.all((await getOpenManifests(actor)).map((row) => getManifest(actor, row.code))) : [];
  const manifests = open.filter((manifest): manifest is ManifestDetail => manifest !== null);
  const fmt = (date: Date) => `${formatDate(date.toISOString(), actor.timeZone)}, ${formatTime(date.toISOString(), actor.timeZone)}`;

  return (
    <>
      <PageHeader
        actor={actor}
        crumbs={['SIMRS', 'CSSD', canCreate ? 'Kirim tray kotor' : 'Manifest retur']}
        title={canCreate ? 'Kirim tray kotor' : 'Manifest retur'}
        description={
          canCreate
            ? 'Centang tray bekas pakai yang dikirim kembali ke CSSD. Operator penerimaan menerima setiap tray dari daftar ini.'
            : 'Tray kotor yang dinyatakan unit. Terima per tray, atau tutup bila tray tidak tiba.'
        }
      />

      <div className="stack">
        {unit ? (
          <section className="card" aria-labelledby="buat-judul">
            <h2 id="buat-judul">Kirim tray kotor ke CSSD</h2>
            {unit.trays.length === 0 ? (
              <p className="muted">Tidak ada tray unit {actor.unitCode} yang bisa dikembalikan sekarang.</p>
            ) : (
              <CreateManifest trays={unit.trays} />
            )}
          </section>
        ) : null}

        {canReceive ? (
          <section className="card" aria-labelledby="terima-manifest-judul">
            <h2 id="terima-manifest-judul">Manifest terbuka ({manifests.length})</h2>
            {manifests.length === 0 ? (
              <p className="muted">
                Belum ada manifest retur yang menunggu diterima. Penerimaan tanpa manifest tetap bisa di halaman Penerimaan.
              </p>
            ) : (
              <ul className="case-list">
                {manifests.map((manifest) => (
                  <li key={manifest.id} className="case-row">
                    <div className="case-row__head">
                      <div className="case-row__id">
                        <span className="strong num">{manifest.code}</span>
                        <span className="muted num">Unit {manifest.originUnit.code}</span>
                      </div>
                      <div className="case-row__meta">
                        <span className="strong">
                          {manifest.lines.length} tray, {manifest.lines.filter((line) => line.outcome === 'PENDING').length} belum diterima
                        </span>
                        <span className="muted">
                          Dibuat {fmt(manifest.createdAt)}
                          {manifest.note ? `. ${manifest.note}` : ''}
                        </span>
                      </div>
                      <div className="case-row__status">
                        <Tag label={MANIFEST_STATUS[manifest.status].label} tone={MANIFEST_STATUS[manifest.status].tone} />
                      </div>
                    </div>
                    <ul className="case-list">
                      {manifest.lines.map((line) => (
                        <li key={line.id} className="case-row">
                          <div className="case-row__head">
                            <div className="case-row__id">
                              <span className="strong num">{line.tray.code}</span>
                              <span className="muted">{line.tray.setTemplate.name}</span>
                            </div>
                            <div className="case-row__meta">
                              <span className="muted">
                                Dinyatakan unit: {line.declaredCount} komponen. Isi resep:{' '}
                                {line.recipe?.components.map((component) => `${component.name} ${component.quantity}`).join(', ') ||
                                  'belum ada resep aktif'}
                                .
                              </span>
                              {shortText(line) ? <span className="hint-hold">{shortText(line)}</span> : null}
                            </div>
                            <div className="case-row__status">
                              <Tag label={MANIFEST_LINE[line.outcome].label} tone={MANIFEST_LINE[line.outcome].tone} />
                            </div>
                          </div>
                          <ReceiveLine manifest={manifest} line={line} timeZone={actor.timeZone} />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {unit ? (
          <section className="card" aria-labelledby="daftar-manifest-judul">
            <h2 id="daftar-manifest-judul">
              Manifest unit {actor.unitCode} ({unit.manifests.length})
            </h2>
            {unit.manifests.length === 0 ? (
              <p className="muted">Unit Anda belum mengirim manifest retur.</p>
            ) : (
              <ul className="admin-list">
                {unit.manifests.map((manifest) => (
                  <li key={manifest.id} className="admin-row">
                    <div className="admin-row__head">
                      <span className="strong num">{manifest.code}</span>
                      <span className="strong">{manifest.lines.length} tray</span>
                      <span className="muted">
                        Dibuat {fmt(manifest.createdAt)}
                        {manifest.completedAt ? `, selesai ${fmt(manifest.completedAt)}` : ''}
                        {manifest.note ? `. ${manifest.note}` : ''}
                      </span>
                      <span className="admin-row__tags">
                        <Tag label={MANIFEST_STATUS[manifest.status].label} tone={MANIFEST_STATUS[manifest.status].tone} />
                      </span>
                    </div>
                    <ul className="handover__lines">
                      {manifest.lines.map((line) => (
                        <li key={line.id} className="handover__line">
                          <span className="handover__package">
                            <span className="strong num">{line.tray.code}</span>
                            <span className="muted">
                              dinyatakan {line.declaredCount} komponen
                              {shortText(line) ? `. ${shortText(line)}` : ''}
                              {line.note ? `. ${line.note}` : ''}
                            </span>
                          </span>
                          <Tag label={MANIFEST_LINE[line.outcome].label} tone={MANIFEST_LINE[line.outcome].tone} />
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </>
  );
}
