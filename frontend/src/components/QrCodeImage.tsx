import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeImageProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeImage({ value, size = 220, label }: QrCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: {
        dark: '#0b1320',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch((err) => {
        console.error('Error generando QR:', err);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return <div className="qr-placeholder">Generando código QR...</div>;
  }

  return (
    <div className="qr-wrapper">
      <img
        src={dataUrl}
        alt={label ?? 'Código QR TribunaPay'}
        width={size}
        height={size}
        className="qr-image"
      />
      {label ? <span className="qr-caption">{label}</span> : null}
    </div>
  );
}
