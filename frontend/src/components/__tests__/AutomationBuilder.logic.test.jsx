import { describe, it, expect } from 'vitest';
import {
  nodeH,
  outputHandlesOf,
  handlePos,
  layoutTree,
  makeNode,
  edgePath,
} from '../AutomationBuilderView.jsx';
import { NODE_W, madeTopDown, placed, handleLabel } from '../flowCards.jsx';

describe('nodeH', () => {
  const choice = (k) => ({ type: 'choice', options: Array.from({ length: k }, (_, i) => ({ id: `${i}`, title: `T${i}` })) });
  it('grows by one row for every option', () => {
    expect(nodeH(choice(3)) - nodeH(choice(2))).toBe(nodeH(choice(2)) - nodeH(choice(1)));
    expect(nodeH(choice(3))).toBeGreaterThan(nodeH(choice(2)));
  });
  it('grows with actions, but only up to four and a "more" line', () => {
    const a = (k) => nodeH({ type: 'action', actions: new Array(k).fill({}) });
    expect(a(2)).toBeGreaterThan(a(1));
    expect(a(10)).toBe(a(5));
  });
  it('a closed card is only its top, the start card never closes', () => {
    expect(nodeH({ ...choice(3), collapsed: true })).toBeLessThan(nodeH({ type: 'delay' }));
    expect(nodeH({ type: 'trigger', collapsed: true })).toBe(nodeH({ type: 'trigger' }));
  });
});

describe('outputHandlesOf', () => {
  it('returns ["default"] for trigger', () => {
    expect(outputHandlesOf({ type: 'trigger' })).toEqual(['default']);
  });

  it('returns ["yes","no"] for condition', () => {
    expect(outputHandlesOf({ type: 'condition' })).toEqual(['yes', 'no']);
  });

  it('returns ["default"] for message without buttons', () => {
    expect(outputHandlesOf({ type: 'message' })).toEqual(['default']);
  });

  it('returns ["default"] for message with empty buttons', () => {
    expect(outputHandlesOf({ type: 'message', buttons: [] })).toEqual(['default']);
  });

  it('returns button handles for message with buttons', () => {
    expect(outputHandlesOf({ type: 'message', buttons: ['A', 'B'] })).toEqual(['btn:0', 'btn:1']);
  });

  it('returns ["default"] for action', () => {
    expect(outputHandlesOf({ type: 'action' })).toEqual(['default']);
  });

  it('returns ["default"] for delay', () => {
    expect(outputHandlesOf({ type: 'delay' })).toEqual(['default']);
  });

  it('returns ["default"] for unknown type', () => {
    expect(outputHandlesOf({ type: 'unknown' })).toEqual(['default']);
  });
});

describe('handlePos', () => {
  const ask = { id: 'c', type: 'choice', x: 100, y: 50, options: [{ id: 'a', title: 'Yes' }, { id: 'b', title: 'No' }] };
  it('joins on the left side and leaves on the right side', () => {
    for (const type of ['message', 'delay', 'condition', 'action']) {
      const n = { type, x: 100, y: 50 };
      expect(handlePos(n, 'input').x).toBe(100);
      outputHandlesOf(n).forEach(h => expect(handlePos(n, 'output', h).x).toBe(100 + NODE_W));
    }
  });
  it('every answer has its own exit, in order, inside the card', () => {
    const ys = outputHandlesOf(ask).map(h => handlePos(ask, 'output', h).y);
    expect(ys).toHaveLength(3);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(ys).size).toBe(3);
    expect(ys[2]).toBeLessThan(ask.y + nodeH(ask));
  });
  it('a closed card has one exit, level with its entry', () => {
    const n = { ...ask, collapsed: true };
    expect(new Set(outputHandlesOf(n).map(h => handlePos(n, 'output', h).y))).toEqual(new Set([handlePos(n, 'input').y]));
  });
  it('names the exits', () => {
    expect(outputHandlesOf(ask).map(h => handleLabel(ask, h))).toEqual(['Yes', 'No', 'Something else']);
    expect(handleLabel({ type: 'message', messageMode: 'direct', directType: 'quick_reply', directData: { buttons: [{ title: 'Buy' }] } }, 'btn:0')).toBe('Buy');
  });
});

describe('makeNode', () => {
  it('creates trigger node with defaults', () => {
    const n = makeNode('trigger', 10, 20, 'n99', []);
    expect(n.type).toBe('trigger');
    expect(n.x).toBe(10);
    expect(n.y).toBe(20);
    expect(n.id).toBe('n99');
    expect(n.triggerKind).toBe('keyword');
    expect(n.keyword).toBe('');
  });

  it('creates message node with empty templateId', () => {
    const n = makeNode('message', 0, 0, 'n1', []);
    expect(n.type).toBe('message');
    expect(n.templateId).toBe('');
    expect(n.bindings).toEqual({});
  });

  it('creates condition node with empty rules', () => {
    const n = makeNode('condition', 0, 0, 'n1', []);
    expect(n.type).toBe('condition');
    expect(n.matchMode).toBe('all');
    expect(n.rules).toEqual([]);
  });

  it('creates action node with empty actions', () => {
    const n = makeNode('action', 0, 0, 'n1', []);
    expect(n.type).toBe('action');
    expect(n.actions).toEqual([]);
  });

  it('creates delay node with default duration', () => {
    const n = makeNode('delay', 0, 0, 'n1', []);
    expect(n.type).toBe('delay');
    expect(n.delayMode).toBe('duration');
    expect(n.waitValue).toBe('10');
    expect(n.waitUnit).toBe('minutes');
  });

  it('creates api node with POST default', () => {
    const n = makeNode('api', 0, 0, 'n1', []);
    expect(n.type).toBe('api');
    expect(n.method).toBe('POST');
    expect(n.headers).toEqual({});
  });

  it('creates handoff node with defaults', () => {
    const n = makeNode('handoff', 0, 0, 'n1', []);
    expect(n.type).toBe('handoff');
    expect(n.assignMode).toBe('first_accept');
    expect(n.priority).toBe('high');
  });

  it('creates ai node with defaults', () => {
    const n = makeNode('ai', 0, 0, 'n1', []);
    expect(n.type).toBe('ai');
    expect(n.aiTask).toBe('lead_qualification');
  });

  it('creates subflow node with defaults', () => {
    const n = makeNode('subflow', 0, 0, 'n1', []);
    expect(n.type).toBe('subflow');
    expect(n.flowId).toBe('');
    expect(n.waitMode).toBe('await');
  });

  it('handles unknown type gracefully', () => {
    const n = makeNode('unknown', 5, 10, 'nX', []);
    expect(n.type).toBe('unknown');
    expect(n.x).toBe(5);
    expect(n.y).toBe(10);
  });
});

describe('layoutTree', () => {
  const n = (id, type = 'message', x = 0, y = 0) => ({ id, type, x, y });
  const at = (r, id) => r.find(q => q.id === id);
  it('puts the next card to the right, level with the exit that leads to it', () => {
    const r = layoutTree([n('a', 'trigger'), n('b')], [{ from: 'a', to: 'b' }]);
    expect(at(r, 'b').x).toBeGreaterThan(at(r, 'a').x + NODE_W);
    expect(Math.abs(handlePos(at(r, 'a'), 'output').y - handlePos(at(r, 'b'), 'input').y)).toBeLessThanOrEqual(1);
  });
  it('never puts one card on another, also with loops and shared next cards', () => {
    const nodes = [n('a', 'trigger'), ...'bcdefgh'.split('').map(i => n(i, i < 'e' ? 'condition' : 'message')), n('z', 'trigger')];
    const edges = [['a', 'b'], ['b', 'c'], ['b', 'd'], ['c', 'e'], ['c', 'f'], ['d', 'f'], ['d', 'g'], ['g', 'h'], ['h', 'b'], ['a', 'h']].map(([from, to]) => ({ from, to }));
    const r = layoutTree(nodes, edges);
    expect(r).toHaveLength(nodes.length);
    for (const p of r) for (const q of r) if (p.id < q.id) expect(p.x + NODE_W <= q.x || q.x + NODE_W <= p.x || p.y + nodeH(p) <= q.y || q.y + nodeH(q) <= p.y).toBe(true);
  });
  it('handles no cards, and keeps everything else of a card', () => {
    expect(layoutTree([], [])).toEqual([]);
    expect(layoutTree([{ ...n('a'), question: 'Hi?' }], [])[0]).toMatchObject({ id: 'a', question: 'Hi?' });
  });
  it('places old top-down flows again, and leaves new ones as they are', () => {
    const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }];
    const old = [n('a', 'trigger', 80, 60), n('b', 'message', 80, 250), n('c', 'message', 80, 440)];
    expect(madeTopDown(old, edges)).toBe(true);
    const now = placed(old, edges);
    expect(madeTopDown(now, edges)).toBe(false);
    expect(placed(now, edges)).toBe(now);
  });
});

describe('edgePath', () => {
  it('generates a cubic bezier path string', () => {
    const path = edgePath(0, 0, 100, 200);
    expect(path).toContain('M 0 0');
    expect(path).toContain('C');
    expect(path).toContain('100 200');
  });

  it('leaves to the right and arrives from the left', () => {
    expect(edgePath(0, 10, 400, 90)).toBe('M 0 10 C 200 10, 200 90, 400 90');
    expect(edgePath(0, 0, 20, 50)).toBe('M 0 0 C 50 0, -30 50, 20 50');
  });
});
