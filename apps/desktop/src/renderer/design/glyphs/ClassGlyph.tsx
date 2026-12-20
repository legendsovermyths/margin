import type { MoveClass } from '@margin/core/types';
import { CLASS_LABEL, glyphMarkup } from './glyphs';

export function ClassGlyph({ cls, size = 16, title }: { cls: MoveClass; size?: number; title?: string }) {
  return (
    <svg
      className="class-glyph"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role="img"
      aria-label={title ?? CLASS_LABEL[cls]}
      dangerouslySetInnerHTML={{ __html: `<title>${title ?? CLASS_LABEL[cls]}</title>${glyphMarkup(cls)}` }}
    />
  );
}
