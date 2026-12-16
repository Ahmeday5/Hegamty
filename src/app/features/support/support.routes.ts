import { Routes } from '@angular/router';

/** Mounted at `/support`. */
export const supportRoutes: Routes = [
  {
    path: 'info',
    title: 'بيانات الدعم · HiCan',
    loadComponent: () => import('./pages/support-info/support-info.component').then((m) => m.SupportInfoComponent),
  },
  {
    path: 'complaints',
    title: 'الشكاوى والاقتراحات · HiCan',
    loadComponent: () => import('./pages/complaints-list/complaints-list.component').then((m) => m.ComplaintsListComponent),
  },
  { path: '', redirectTo: 'complaints', pathMatch: 'full' },
];
