import { createBrowserRouter, Navigate } from "react-router";

import AdminShell from "@/components/admin/AdminShell";
import UserShell from "@/components/user/UserShell";
import AiConfigRoute from "@/routes/admin/ai-config";
import AdminCasesRoute from "@/routes/admin/cases";
import LogsRoute from "@/routes/admin/logs";
import MonitoringRoute from "@/routes/admin/monitoring";
import UsersRoute from "@/routes/admin/users";
import LandingRoute from "@/routes/landing";
import LoginRoute from "@/routes/login";
import CaseDetailRoute from "@/routes/user/case-detail";
import MyCasesRoute from "@/routes/user/cases";
import DashboardRoute from "@/routes/user/dashboard";
import ReportsRoute from "@/routes/user/reports";
import WorkspaceRoute from "@/routes/user/workspace";

export const router = createBrowserRouter([
  { path: "/", element: <LandingRoute /> },
  { path: "/login", element: <LoginRoute /> },
  {
    element: <AdminShell />,
    children: [
      { path: "/users", element: <UsersRoute /> },
      { path: "/admin-cases", element: <AdminCasesRoute /> },
      { path: "/logs", element: <LogsRoute /> },
      { path: "/monitoring", element: <MonitoringRoute /> },
      { path: "/ai-config", element: <AiConfigRoute /> },
    ],
  },
  {
    element: <UserShell />,
    children: [
      { path: "/dashboard", element: <DashboardRoute /> },
      { path: "/cases", element: <MyCasesRoute /> },
      { path: "/cases/:id", element: <CaseDetailRoute /> },
      { path: "/reports", element: <ReportsRoute /> },
    ],
  },
  { path: "/workspace/:id", element: <WorkspaceRoute /> },
  { path: "*", element: <Navigate to="/" replace /> },
]);