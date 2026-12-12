/**
 * Optional SVG QR helper.
 * Requires the optional peer dependency `qrcode`:
 *   npm install qrcode
 *   npm install -D @types/qrcode
 */

export type QrSvgOptions = {
  /** Module / margin size passed to qrcode (default 2). */
  margin?: number;
  /** Error correction level (default M). */
  errorCorrectionLevel?: "L" | "M" | "Q" | "H";
  /** Foreground color (default #111111). */
  color?: string;
  /** Background color (default #ffffff). */
  background?: string;
  /** Output width in px (default 256). */
  width?: number;
};

/**
 * Encode `text` as an SVG string using the `qrcode` package.
 * Throws a clear error if `qrcode` is not installed.
 */
export async function guestUrlToSvg(
  text: string,
  options: QrSvgOptions = {},
): Promise<string> {
  let QRCode: typeof import("qrcode");
  try {
    QRCode = await import("qrcode");
  } catch {
    throw new Error(
      'guestUrlToSvg requires the optional peer dependency "qrcode". Install with: npm install qrcode',
    );
  }
  const svg = await QRCode.toString(text, {
    type: "svg",
    margin: options.margin ?? 2,
    errorCorrectionLevel: options.errorCorrectionLevel ?? "M",
    width: options.width ?? 256,
    color: {
      dark: options.color ?? "#111111",
      light: options.background ?? "#ffffff",
    },
  });
  return svg;
}
