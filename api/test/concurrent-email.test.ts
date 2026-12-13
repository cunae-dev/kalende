import assert from 'node:assert/strict';
import { it } from 'node:test';
import { PASSWORD, setupAdmin, signupBody, testApp } from './helpers.ts';

it('confirmation d’adresse et réinitialisation concurrentes se terminent sans erreur serveur', async () => {
  const app = await testApp();
  try {
    const headers = await setupAdmin(app);
    const changed = await app.inject({
      method: 'PATCH', url: '/api/v1/auth/me', headers,
      payload: { email: 'nouvelle@exemple.test', currentPassword: PASSWORD },
    });
    assert.equal(changed.statusCode, 200);
    const forgot = await app.inject({
      method: 'POST', url: '/api/v1/auth/password/forgot', payload: { identifier: signupBody.email },
    });
    assert.equal(forgot.statusCode, 202);
    await app.mail?.idle();
    const [confirmToken, resetToken] = ['valider', 'reinitialiser'].map((route) =>
      app.mailer.sent.flatMap((mail) => [...mail.text.matchAll(new RegExp(`/${route}\\?token=([^,\\s]+)`, 'g'))]).at(-1)?.[1],
    );
    assert.ok(confirmToken);
    assert.ok(resetToken);
    const responses = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/auth/verify', payload: { token: confirmToken } }),
      app.inject({ method: 'POST', url: '/api/v1/auth/password/reset', payload: { token: resetToken, newPassword: 'nouveau mot de passe solide' } }),
    ]);
    assert.deepEqual(responses.map((response) => response.statusCode).sort(), [204, 422]);
  } finally {
    await app.close();
  }
});
