const routes = [
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    children: [
      { path: '', component: () => import('@/pages/IndexPage.vue') },
      { path: 'dashboard', component: () => import('@/pages/DashboardPage.vue') },
      { path: 'empresas', component: () => import('@/pages/CompanyPickerPage.vue') },
      { path: 'settings/connections', component: () => import('@/pages/settings/ConnectionsPage.vue') },
      { path: 'settings/export', component: () => import('@/pages/settings/ExportSettingsPage.vue') },
      { path: 'settings/software-house', component: () => import('@/pages/settings/SoftwareHousePage.vue') },
      // Contador agora é só o e-mail, na tela Empresas (rota antiga leva para lá).
      { path: 'settings/accountant', redirect: '/empresas' },
      { path: 'company', component: () => import('@/pages/settings/CompanyPage.vue') }
    ],
  },

  // Always leave this as last one,
  // but you can also remove it
  {
    path: '/:catchAll(.*)*',
    component: () => import('@/pages/ErrorNotFound.vue'),
  }
]

export default routes
