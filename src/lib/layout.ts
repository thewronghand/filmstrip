export interface Rect { x: number; y: number; width: number; height: number }
export interface FrameLayout {
  width: number;
  photoHeight: number;
  stripHeight: number;
  height: number;
  margin: number;
  fontSize: number;
  lowerFontSize: number;
  upperY: number;
  lowerY: number;
  logoHeight: number;
  dividerX: number;
  dividerTop: number;
  dividerHeight: number;
  regions: { topLeft: Rect; bottomLeft: Rect; logo: Rect; topRight: Rect; bottomRight: Rect };
}

export interface FrameMeasurements { topRightWidth: number; bottomRightWidth: number }

// Measured text widths are supplied by the same canvas context used to draw the strip.
export function calculateLayout(width: number, photoHeight: number, measurements: FrameMeasurements = { topRightWidth: 0, bottomRightWidth: 0 }): FrameLayout {
  if (!Number.isFinite(width) || !Number.isFinite(photoHeight) || width <= 0 || photoHeight <= 0) {
    throw new Error('사진 크기가 올바르지 않습니다.');
  }
  const shortSide = Math.min(width, photoHeight);
  const stripHeight = Math.max(1, Math.round(shortSide * 0.105));
  const margin = stripHeight * 0.45;
  const fontSize = stripHeight * 0.24;
  const gap = stripHeight * 0.20;
  const usableWidth = width - margin * 2;
  const measuredTextWidth = Math.max(measurements.topRightWidth, measurements.bottomRightWidth);
  const textWidth = Math.min(usableWidth * 0.42, measuredTextWidth || stripHeight * 0.45);
  const textX = width - margin - textWidth;
  const dividerX = textX - gap;
  const logoWidth = stripHeight * 1.6;
  const logoX = dividerX - gap - logoWidth;
  const leftWidth = Math.max(1, logoX - gap - margin);
  const rowHeight = stripHeight * 0.35;
  const topY = photoHeight + stripHeight * 0.18;
  const bottomY = photoHeight + stripHeight * 0.5;
  return {
    width, photoHeight, stripHeight, height: photoHeight + stripHeight, margin, fontSize,
    lowerFontSize: fontSize * 0.86,
    upperY: photoHeight + stripHeight * 0.36,
    lowerY: photoHeight + stripHeight * 0.68,
    logoHeight: stripHeight * 0.43,
    dividerX, dividerTop: photoHeight + stripHeight * 0.25, dividerHeight: stripHeight * 0.5,
    regions: {
      topLeft: { x: margin, y: topY, width: leftWidth, height: rowHeight },
      bottomLeft: { x: margin, y: bottomY, width: leftWidth, height: rowHeight },
      logo: { x: logoX, y: photoHeight + stripHeight * 0.2, width: logoWidth, height: stripHeight * 0.6 },
      topRight: { x: textX, y: topY, width: textWidth, height: rowHeight },
      bottomRight: { x: textX, y: bottomY, width: textWidth, height: rowHeight },
    },
  };
}
