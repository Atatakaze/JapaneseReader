import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'today' },
      {
        path: 'today',
        loadComponent: () =>
          import('./pages/today/today.component').then((m) => m.TodayComponent),
      },
      {
        path: 'conversation',
        loadComponent: () =>
          import('./pages/conversation/conversation.component').then(
            (m) => m.ConversationComponent,
          ),
      },
      {
        path: 'read/:id',
        loadComponent: () =>
          import('./pages/reader/reader.component').then((m) => m.ReaderComponent),
      },
      {
        path: 'dictionary',
        loadComponent: () =>
          import('./pages/dictionary/dictionary.component').then(
            (m) => m.DictionaryComponent,
          ),
      },
      {
        path: 'archive',
        loadComponent: () =>
          import('./pages/archive/archive.component').then((m) => m.ArchiveComponent),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./pages/settings/settings.component').then((m) => m.SettingsComponent),
      },
    ],
  },
  { path: '**', redirectTo: 'today' },
];
