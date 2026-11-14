const { db, tx } = require('./db');

const EN = [
  ['Sign-in code', 'Netflix: Your sign-in code', 'Enter this code to sign in', 'code'],
  ['Temporary access code', 'Your Netflix temporary access code', 'Your temporary access code', 'code'],
  ['Verification code', 'Verification code. Expires in 15 minutes', 'Verify with this code', 'code'],
  ['Password reset link', 'Complete your password reset request', 'Reset your password', 'link'],
  ['Approve new sign-in', 'Netflix: New sign-in request', 'Approve new sign in request', 'link'],
  ['Household update link', 'Important: How to update your Netflix Household', 'Did you request to update your Netflix Household', 'link'],
];
const ES = [
  ['Sign-in code', 'Netflix: Tu código de inicio de sesión', 'Ingresa este código para iniciar sesión', 'code'],
  ['Temporary access code', 'Tu código de acceso temporal de Netflix', 'Tu código de acceso temporal', 'code'],
  ['Verification code', 'Este código vence en 15 minutos', 'Código de verificación', 'code'],
  ['Password reset link', 'Completa tu solicitud de restablecimiento de contraseña', 'Restablece tu contraseña', 'link'],
  ['Approve new sign-in', 'Netflix: Nueva solicitud de inicio de sesión', 'Aprueba la nueva solicitud de inicio de sesión', 'link'],
  ['Household update link', 'Importante: Cómo actualizar tu Hogar con Netflix', '¿Solicitaste actualizar tu Hogar con Netflix?', 'link'],
];

function seedLanguages() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM languages').get().n;
  if (n > 0) return;
  tx(() => {
    const insL = db.prepare('INSERT INTO languages(name, enabled, position) VALUES(?,?,?)');
    const insF = db.prepare('INSERT INTO filters(language_id, enabled, option, subject, body, shows, link_hint, position) VALUES(?,?,?,?,?,?,?,?)');
    [['English', EN], ['Spanish', ES]].forEach(([name, rows], li) => {
      const id = insL.run(name, 1, li).lastInsertRowid;
      rows.forEach((r, i) => insF.run(id, 1, r[0], r[1], r[2], r[3], '', i));
    });
  });
}

module.exports = { seedLanguages };
