import { Navigate, Route, Routes } from 'react-router-dom';
import {
  AdminShell,
  CustomerShell,
  GuestOnly,
  PublicShell,
  RequireAuth,
  RiderShell,
} from '@/components/layouts';
import { LandingPage } from '@/pages/Landing';
import { LoginPage } from '@/pages/Login';
import { RegisterPage } from '@/pages/Register';
import { CheckoutReturnPage } from '@/pages/CheckoutReturn';
import { CustomerHome } from '@/pages/customer/Home';
import { RequestServicePage } from '@/pages/customer/RequestService';
import { CustomerOrdersPage } from '@/pages/customer/Orders';
import { TrackPage } from '@/pages/customer/Track';
import { BillingPage } from '@/pages/customer/Billing';
import { CustomerDebtPage } from '@/pages/customer/Debt';
import { ProfilePage } from '@/pages/customer/Profile';
import { NotificationsPage } from '@/pages/customer/Notifications';
import { RiderJobsPage } from '@/pages/rider/Jobs';
import { RiderJobDetailPage } from '@/pages/rider/JobDetail';
import { AdminDashboard } from '@/pages/admin/Dashboard';
import { AdminOrdersPage } from '@/pages/admin/Orders';
import { AdminInventoryPage } from '@/pages/admin/Inventory';
import { AdminDebtPage } from '@/pages/admin/Debt';
import { AdminRidersPage } from '@/pages/admin/Riders';
import { AdminLiveMapPage } from '@/pages/admin/LiveMap';
import { AdminSmsPage } from '@/pages/admin/Sms';
import { AdminPaymentsPage } from '@/pages/admin/Payments';
import { AdminReportsPage } from '@/pages/admin/Reports';
import { AdminSettingsPage } from '@/pages/admin/Settings';
import { AdminAccountsPage } from '@/pages/admin/Accounts';
import { AdminPricingPage } from '@/pages/admin/Pricing';
import { ReceiptPage } from '@/pages/Receipt';

export function App() {
  return (
    <Routes>
      <Route element={<PublicShell />}>
        <Route index element={<LandingPage />} />
        <Route path="checkout/return" element={<CheckoutReturnPage />} />
        <Route path="receipt/:token" element={<ReceiptPage />} />
        <Route element={<GuestOnly />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
      </Route>

      <Route element={<RequireAuth roles={['customer']} />}>
        <Route path="app" element={<CustomerShell />}>
          <Route index element={<CustomerHome />} />
          <Route path="request" element={<RequestServicePage />} />
          <Route path="orders" element={<CustomerOrdersPage />} />
          <Route path="track/:orderId" element={<TrackPage />} />
          <Route path="billing" element={<BillingPage />} />
          <Route path="debt" element={<CustomerDebtPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>
      </Route>

      <Route element={<RequireAuth roles={['rider']} />}>
        <Route path="rider" element={<RiderShell />}>
          <Route index element={<RiderJobsPage />} />
          <Route path="job/:orderId" element={<RiderJobDetailPage />} />
          <Route path="notifications" element={<RiderJobsPage />} />
        </Route>
      </Route>

      <Route element={<RequireAuth roles={['admin', 'staff']} />}>
        <Route path="admin" element={<AdminShell />}>
          <Route index element={<AdminDashboard />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="inventory" element={<AdminInventoryPage />} />
          <Route path="debt" element={<AdminDebtPage />} />
          <Route path="riders" element={<AdminRidersPage />} />
          <Route path="map" element={<AdminLiveMapPage />} />
          <Route path="sms" element={<AdminSmsPage />} />
          <Route path="payments" element={<AdminPaymentsPage />} />
          <Route path="pricing" element={<AdminPricingPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route
            path="notifications"
            element={<NotificationsPage title="Admin inbox" eyebrow="System" />}
          />
          <Route path="accounts" element={<AdminAccountsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
