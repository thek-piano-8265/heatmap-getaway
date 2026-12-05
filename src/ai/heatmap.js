// Long-term memory of which streets you use, across all runs. Decays slowly so
// changing your habits eventually pays off.
export class Heatmap {
  constructor(state) {
    this.edges = state?.edges ?? {};
    this.total = state?.total ?? 0;
  }
  add(edgeId, w = 1) {
    this.edges[edgeId] = (this.edges[edgeId] || 0) + w;
    this.total += w;
  }
  decay(f = 0.85) {
    for (const k of Object.keys(this.edges)) {
      this.edges[k] *= f;
      if (this.edges[k] < 0.05) delete this.edges[k];
    }
    this.total *= f;
  }
  value(edgeId) { return this.edges[edgeId] || 0; }
  max() { return Math.max(1, ...Object.values(this.edges)); }
  toJSON() { return { edges: this.edges, total: this.total }; }
}
