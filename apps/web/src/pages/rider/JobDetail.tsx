import { Navigate, useParams } from 'react-router-dom';

/** Deep links land on the map-first rider dashboard with the job selected. */
export function RiderJobDetailPage() {
  const { orderId } = useParams();
  if (!orderId) return <Navigate to="/rider" replace />;
  return <Navigate to={`/rider?job=${orderId}`} replace />;
}
