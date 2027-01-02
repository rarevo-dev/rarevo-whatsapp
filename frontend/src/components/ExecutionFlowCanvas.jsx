import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';
import { FONT, APP_ZOOM, appRect } from '../constants.js';
import { NODE_W, nodeH, handlePos, edgePath, placed, CardBody, cardFrame } from './flowCards.jsx';

/* ── Design Tokens ──────────────────────────────────────────────────────────── */
const C = {
  pageBg: '#F7F7F3',
  dot: '#E5E5E0',
  nodeBorder: '#E5E5E0',
  nodeBorderExecuted: '#0F6E56',
  nodeBorderError: '#A32D2D',
  nodeBg: '#FFFFFF',
  text1: '#111111',
  text2: '#222222',
  text3: '#444444',
  text4: '#666666',
  text5: '#777777',
  muted: '#888888',
  edgeDefault: '#D5D5D0',
  edgeExecuted: '#0F6E56',
  edgeError: '#A32D2D',
  green: '#0F6E56',
  greenBg: '#E1F5EE',
  red: '#A32D2D',
  redBg: '#FCEBEB',
  blue: '#1565C0',
  blueBg: '#E3F2FD',
  orange: '#E65100',
  orangeBg: '#FFF3E0',
  purple: '#534AB7',
  purpleBg: '#EEEDFE',
};

/* ── A card, with what happened on it ── */
function ExecutionNode({ node, step, isSelected, onClick }) {
  const failed = step?.status === 'error'; const color = failed ? C.red : C.green;
  const took = step?.completed_at ? Math.round(new Date(step.completed_at) - new Date(step.started_at)) : null;
  return (
    <div className="execution-node" onClick={() => onClick(node, step)} style={{ ...cardFrame(node, false), ...(step ? { boxShadow: `0 0 0 ${isSelected ? 3 : 2}px ${color}, 0 6px 16px rgba(24,24,27,.1)` } : {}), cursor: 'pointer', opacity: step ? 1 : 0.5, zIndex: isSelected ? 10 : 1 }}>
      {step && <span style={{ position: 'absolute', top: -12, right: 12, zIndex: 2, padding: '2px 9px', borderRadius: 6, background: color, color: '#fff', fontSize: 12, fontWeight: 600 }}>
        {failed ? 'Failed' : 'Done'} {new Date(step.started_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}{took !== null ? `, ${took} ms` : ''}</span>}
      <CardBody n={node} />
    </div>
  );
}

/* ── Main Canvas ────────────────────────────────────────────────────────────── */
export default function ExecutionFlowCanvas({ nodes: saved, edges, steps, onNodeClick, selectedNodeId }) {
  const nodes = useMemo(() => placed(saved || [], edges || []), [saved, edges]);
  const containerRef = useRef(null);
  const [transform, setTransform] = useState({ x: 40, y: 30, scale: 0.75 });
  const [panning, setPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0, tx: 0, ty: 0 });

  // Build step lookup by node_id
  const stepMap = useMemo(() => {
    const map = {};
    (steps || []).forEach(step => { map[step.node_id] = step; });
    return map;
  }, [steps]);

  // Executed node ids
  const executedNodeIds = useMemo(() => new Set((steps || []).map(s => s.node_id)), [steps]);

  // Pan / zoom handlers
  const onWheel = useCallback((e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // Zoom
      const rect = appRect(containerRef.current);
      if (!rect) return;
      const mx = (e.clientX / APP_ZOOM) - rect.left;
      const my = (e.clientY / APP_ZOOM) - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setTransform(t => {
        const newScale = Math.max(0.3, Math.min(2.0, t.scale * factor));
        const scaleRatio = newScale / t.scale;
        return {
          x: mx - (mx - t.x) * scaleRatio,
          y: my - (my - t.y) * scaleRatio,
          scale: newScale,
        };
      });
    } else {
      // Pan
      setTransform(t => ({ ...t, x: t.x - e.deltaX, y: t.y - e.deltaY }));
    }
  }, []);

  const onMouseDown = useCallback((e) => {
    if (e.target.closest('.execution-node')) return;
    setPanning(true);
    panStart.current = { x: (e.clientX / APP_ZOOM), y: (e.clientY / APP_ZOOM), tx: transform.x, ty: transform.y };
  }, [transform]);

  const onMouseMove = useCallback((e) => {
    if (!panning) return;
    setTransform({
      ...transform,
      x: panStart.current.tx + ((e.clientX / APP_ZOOM) - panStart.current.x),
      y: panStart.current.ty + ((e.clientY / APP_ZOOM) - panStart.current.y),
    });
  }, [panning, transform]);

  const onMouseUp = useCallback(() => setPanning(false), []);

  useEffect(() => {
    if (!panning) return;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [panning, onMouseMove, onMouseUp]);

  const fitToScreen = useCallback(() => {
    if (!nodes.length || !containerRef.current) return;
    const rect = appRect(containerRef.current);
    const xs = nodes.map(n => n.x);
    const ys = nodes.map(n => n.y);
    const hs = nodes.map(n => nodeH(n));
    const minX = Math.min(...xs) - 40;
    const minY = Math.min(...ys) - 40;
    const maxX = Math.max(...xs.map((x, i) => x + NODE_W)) + 40;
    const maxY = Math.max(...ys.map((y, i) => y + hs[i])) + 40;
    const contentW = maxX - minX;
    const contentH = maxY - minY;
    const scale = Math.min(rect.width / contentW, rect.height / contentH, 1.0);
    setTransform({ x: 40 - minX * scale + (rect.width - contentW * scale) / 2, y: 30 - minY * scale + (rect.height - contentH * scale) / 2, scale: Math.max(0.3, scale * 0.9) });
  }, [nodes]);

  useEffect(() => { fitToScreen(); }, [fitToScreen]);

  // Edge rendering
  const edgeElements = useMemo(() => {
    return (edges || []).map((e, i) => {
      const fromNode = nodes.find(n => n.id === e.from);
      const toNode = nodes.find(n => n.id === e.to);
      if (!fromNode || !toNode) return null;

      const fromPos = handlePos(fromNode, 'output', e.fromHandle);
      const toPos = handlePos(toNode, 'input');
      const d = edgePath(fromPos.x, fromPos.y, toPos.x, toPos.y);

      const isExecuted = executedNodeIds.has(e.from) && executedNodeIds.has(e.to);
      const fromStep = stepMap[e.from];
      const fromHasError = fromStep?.status === 'error';
      const stroke = fromHasError ? C.edgeError : isExecuted ? C.edgeExecuted : C.edgeDefault;
      const strokeWidth = isExecuted ? 2.5 : 1.5;
      const opacity = isExecuted ? 1 : 0.35;

      return (
        <g key={`${e.from}-${e.to}-${i}`} style={{ opacity }}>
          <path d={d} fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeDasharray={isExecuted ? undefined : '1 7'} />
          <circle cx={toPos.x} cy={toPos.y} r={3} fill={stroke} />
        </g>
      );
    }).filter(Boolean);
  }, [edges, nodes, executedNodeIds, stepMap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden', position: 'relative' }}>
      {/* Toolbar */}
      <div style={{
        position: 'absolute', top: 12, right: 12, zIndex: 20,
        display: 'flex', gap: 6, background: 'rgba(255,255,255,0.95)',
        borderRadius: 6, padding: '6px 8px', border: `1px solid ${C.nodeBorder}`,
        boxShadow: '0 2px 8px rgba(0,0,0,.06)',
      }}>
        <button onClick={fitToScreen} title="Fit to screen" style={iconBtnStyle}>
          <Maximize size={15} />
        </button>
        <button onClick={() => setTransform(t => ({ ...t, scale: Math.min(2, t.scale * 1.15) }))} title="Zoom in" style={iconBtnStyle}>
          <ZoomIn size={15} />
        </button>
        <button onClick={() => setTransform(t => ({ ...t, scale: Math.max(0.3, t.scale / 1.15) }))} title="Zoom out" style={iconBtnStyle}>
          <ZoomOut size={15} />
        </button>
      </div>

      {/* Legend */}
      <div style={{
        position: 'absolute', bottom: 12, left: 12, zIndex: 20,
        display: 'flex', gap: 12, background: 'rgba(255,255,255,0.95)',
        borderRadius: 6, padding: '8px 12px', border: `1px solid ${C.nodeBorder}`,
        boxShadow: '0 2px 8px rgba(0,0,0,.06)', fontSize: 11, fontFamily: FONT, color: C.text4,
      }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 12, borderRadius: 6, border: `2px solid ${C.nodeBorderExecuted}`, background: '#fff' }} />
          Executed
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 12, borderRadius: 6, border: `2px solid ${C.nodeBorderError}`, background: '#fff' }} />
          Error
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 12, borderRadius: 6, border: `2px solid ${C.nodeBorder}`, background: '#fff', opacity: 0.5 }} />
          Not executed
        </span>
      </div>

      {/* Canvas */}
      <div
        ref={containerRef}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        style={{
          flex: 1, position: 'relative', overflow: 'hidden',
          background: C.pageBg, cursor: panning ? 'grabbing' : 'grab',
          touchAction: 'none', userSelect: 'none',
        }}
      >
        {/* Grid */}
        <div style={{
          position: 'absolute', inset: 0,
          backgroundImage: `radial-gradient(${C.dot} 1px, transparent 1px)`,
          backgroundSize: `${18 * transform.scale}px ${18 * transform.scale}px`,
          backgroundPosition: `${transform.x}px ${transform.y}px`,
          pointerEvents: 'none',
        }} />

        {/* World */}
        <div style={{
          position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          transformOrigin: '0 0',
        }}>
          {/* Edges SVG */}
          <svg style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
            {edgeElements}
          </svg>

          {/* Nodes */}
          {(nodes || []).map(node => (
            <ExecutionNode
              key={node.id}
              node={node}
              step={stepMap[node.id]}
              isSelected={selectedNodeId === node.id}
              onClick={onNodeClick}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const iconBtnStyle = {
  width: 28, height: 28, borderRadius: 6,
  border: '1px solid #E5E5E0', background: '#fff',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  cursor: 'pointer', color: C.text4,
};
