/** Soft moving color orbs behind the whole app */
export function AmbientMesh() {
  return (
    <div className="app-mesh" aria-hidden>
      <div className="orb orb-a" />
      <div className="orb orb-b" />
      <div className="orb orb-c" />
    </div>
  );
}
