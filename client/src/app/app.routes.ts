import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { ShellComponent } from './layout/shell.component';
import { DictionaryComponent } from './pages/dictionary/dictionary.component';
import { LoginComponent } from './pages/login/login.component';
import {
  ArchivePlaceholderComponent,
  TodayPlaceholderComponent,
} from './pages/placeholders/placeholders.component';
import { SettingsComponent } from './pages/settings/settings.component';

export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'today' },
      { path: 'today', component: TodayPlaceholderComponent },
      { path: 'dictionary', component: DictionaryComponent },
      { path: 'archive', component: ArchivePlaceholderComponent },
      { path: 'settings', component: SettingsComponent },
    ],
  },
  { path: '**', redirectTo: 'today' },
];
