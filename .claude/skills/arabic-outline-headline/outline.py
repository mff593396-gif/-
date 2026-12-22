"""Shape Arabic lines with HarfBuzz and print them as SVG paths, with one letter's dot left out.

Usage: python3 outline.py FONT.ttf 'line 1' 'line 2' ... > out.json
FONT must be a static instance (fontTools.varLib.instancer for variable fonts).
The first 'dotabove-ar' glyph of the last line is reported separately, not drawn.
Needs: pip install fonttools uharfbuzz
"""
import json, sys, uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
f=TTFont(sys.argv[1]); gs=f.getGlyphSet(); order=f.getGlyphOrder()
font=hb.Font(hb.Face(hb.Blob.from_file_path(sys.argv[1])))
out=[]
lines=sys.argv[2:]
for k,t in enumerate(lines):
    b=hb.Buffer(); b.add_str(t); b.guess_segment_properties(); hb.shape(font,b)
    x=0; pen=SVGPathPen(gs, ntos=lambda v:str(int(round(v)))); bp=BoundsPen(gs); dot=None
    for i,p in zip(b.glyph_infos,b.glyph_positions):
        n=order[i.codepoint]; T=(1,0,0,-1,x+p.x_offset,-p.y_offset)
        if k==len(lines)-1 and dot is None and n=='dotabove-ar':
            q=BoundsPen(gs); gs[n].draw(TransformPen(q,T)); dot=q.bounds
        else:
            gs[n].draw(TransformPen(pen,T)); gs[n].draw(TransformPen(bp,T))
        x+=p.x_advance
    out.append({'text':t,'d':pen.getCommands(),'bounds':[round(v) for v in bp.bounds],'advance':x,'dot':dot})
json.dump(out,sys.stdout,ensure_ascii=False)
