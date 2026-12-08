'use client';

import { useEffect, useRef, useState } from 'react';
import type { SterilizationMethod } from '@/generated/prisma/enums';

/**
 * Pilihan metode mesin beserta penanda wajib uji Bowie-Dick harian.
 * Penanda hanya berlaku untuk mesin uap; nilai dikirim eksplisit sebagai "true"/"false"
 * agar saveDeviceAction dapat menyalakan maupun melepasnya.
 */
export function DeviceFields({
  initialMethod = '',
  initialRequiresBowieDick = false,
}: {
  initialMethod?: SterilizationMethod | '';
  initialRequiresBowieDick?: boolean;
}) {
  const [method, setMethod] = useState<SterilizationMethod | ''>(initialMethod);
  const [requiresBowieDick, setRequiresBowieDick] = useState(initialRequiresBowieDick);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const form = selectRef.current?.form;
    if (!form) return;
    const onReset = () => {
      setMethod(initialMethod);
      setRequiresBowieDick(initialRequiresBowieDick);
    };
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, [initialMethod, initialRequiresBowieDick]);

  const showBowieDick = method === 'STEAM' || requiresBowieDick;

  return (
    <>
      <label className="field">
        <span>Metode</span>
        <select
          ref={selectRef}
          name="method"
          value={method}
          onChange={(event) => {
            const next = event.target.value as SterilizationMethod | '';
            setMethod(next);
            if (next !== 'STEAM' && !initialRequiresBowieDick) setRequiresBowieDick(false);
          }}
          required
        >
          <option value="" disabled>
            Pilih metode
          </option>
          <option value="STEAM">Uap</option>
          <option value="LOW_TEMP">Suhu rendah</option>
        </select>
      </label>
      {showBowieDick ? (
        <>
          <label className="check">
            <input type="checkbox" checked={requiresBowieDick} onChange={(event) => setRequiresBowieDick(event.target.checked)} />
            Wajib uji Bowie-Dick harian
          </label>
          <input type="hidden" name="requiresBowieDick" value={requiresBowieDick ? 'true' : 'false'} />
        </>
      ) : null}
    </>
  );
}
