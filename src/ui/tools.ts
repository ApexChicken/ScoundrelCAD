/** Names, standard shortcuts and grouping of everything on the toolbars. */
export interface Tool { id: string; name: string; key?: string }
const t = (id: string, name: string, key?: string): Tool => ({ id, name, key });
export const PART: Tool[][][] = [
  [[t('sketch', 'Sketch', 'Shift+S')]], [[t('extrude', 'Extrude', 'Shift+E')], [t('revolve', 'Revolve', 'Shift+W')], [t('sweep', 'Sweep')], [t('loft', 'Loft')]],
  [[t('hole', 'Hole')], [t('fillet', 'Fillet', 'Shift+F')], [t('chamfer', 'Chamfer')], [t('draft', 'Draft')], [t('shell', 'Shell')]], [[t('linear', 'Linear pattern')], [t('circular', 'Circular pattern')], [t('mirror', 'Mirror')]],
  [[t('combine', 'Combine')], [t('split', 'Split')], [t('move', 'Transform')], [t('drop', 'Delete part')]], [[t('plane', 'Plane')], [t('import', 'Import')]],
];
export const SKETCH: Tool[][][] = [
  [[t('line', 'Line', 'L')], [t('rect', 'Corner rectangle', 'G'), t('rectc', 'Centre rectangle', 'R'), t('recta', 'Aligned rectangle')], [t('circle', 'Centre circle', 'C'), t('circle3', '3-point circle'), t('ellipse', 'Ellipse')], [t('arc', '3-point arc', 'A'), t('arct', 'Tangent arc', 'Shift+A'), t('arcc', 'Centre arc')], [t('polygon', 'Inscribed polygon'), t('polygono', 'Circumscribed polygon')], [t('slot', 'Slot')], [t('spline', 'Spline'), t('conic', 'Conic')], [t('point', 'Point', 'Shift+S')], [t('image', 'Picture to trace')]],
  [[t('construction', 'Construction', 'Q')]],
  [[t('dimension', 'Dimension', 'D')]],
  [[t('skfillet', 'Sketch fillet', 'Shift+F')], [t('trim', 'Trim', 'M')], [t('extend', 'Extend', 'X')], [t('offset', 'Offset', 'O')], [t('use', 'Use edge', 'U')]],
  [[t('skmirror', 'Mirror')], [t('sklinear', 'Linear pattern')], [t('skcircular', 'Circular pattern')]],
  [[t('coincident', 'Coincident', 'I')], [t('horizontal', 'Horizontal', 'H')], [t('vertical', 'Vertical', 'V')], [t('parallel', 'Parallel', 'B')], [t('perpendicular', 'Perpendicular', 'Shift+L')], [t('tangent', 'Tangent', 'T')], [t('equal', 'Equal', 'E')], [t('concentric', 'Concentric', 'Shift+O')], [t('midpoint', 'Midpoint', 'Shift+M')], [t('symmetric', 'Symmetric', 'Shift+Q')], [t('fix', 'Fix', 'Shift+J')]],
];
