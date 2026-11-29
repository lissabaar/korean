/**
 * The HANIWORD icon as a picture for ImageResponse (next/og): a bold lowercase
 * "h" in white on a deep celadon gradient, with a light highlighter stroke
 * under it — a word marked in a text, which is what the app is about (words
 * picked from what you read). Used for every icon: the browser tab
 * (app/icon.tsx), the home-screen icons named in the manifest
 * (/pwa-icon/192, /pwa-icon/512), iPhone's apple-icon and the link preview.
 *
 * Library module (server: rendered to PNG by ImageResponse). The letters are
 * drawn (an SVG path), not typed: ImageResponse's built-in font has no bold
 * weight and looked thin, and boxes with rounded borders left seams. The picture fills the
 * whole square — phones cut their own shape out of it (maskable), so the
 * mark keeps clear of the edges.
 */

const INK = "#f6f8f6";
const MARK = "#c7e3d4";

/** The icon at `size` pixels square. */
export function appIcon(size: number) {
  const u = size / 100;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(140deg, #6a9a85 0%, #3c5f52 55%, #2a4239 100%)",
      }}
    >
      {/* "h" as one vector drawing (no seams where shapes meet): the tall
          stem and the arch with its leg, all in one stroke weight. */}
      <svg width={52 * u} height={50 * u} viewBox="0 0 52 50" style={{ marginTop: -4 * u }}>
        <path d="M12 6 V44" stroke={INK} strokeWidth="11" strokeLinecap="round" fill="none" />
        <path d="M12 32 A14 14 0 0 1 40 32 V44" stroke={INK} strokeWidth="11" strokeLinecap="round" fill="none" />
      </svg>
      {/* The highlighter stroke under the word. */}
      <div
        style={{
          display: "flex",
          width: 50 * u,
          height: 7 * u,
          marginTop: 7 * u,
          borderRadius: 4 * u,
          background: MARK,
        }}
      />
    </div>
  );
}
