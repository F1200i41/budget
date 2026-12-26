// تسجيل الدخول وحفظ البيانات. وضعين: Firebase (حقيقي) أو تجربة (على الجهاز).
import { firebaseConfig } from './config.js';

export const demo = !firebaseConfig.apiKey;
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';

export async function createStore() {
  return demo ? localStore() : firebaseStore();
}

function localStore() {
  const KEY = 'budget-demo';
  let data = JSON.parse(localStorage.getItem(KEY) || '{"items":[],"income":0}');
  let listener = () => {};
  let authListener = () => {};
  const commit = () => {
    localStorage.setItem(KEY, JSON.stringify(data));
    listener(data);
  };
  return {
    // بنفتكر إنك داخل عشان الريفرش ميرجعكش لشاشة الدخول
    onUser(cb) { authListener = cb; cb(localStorage.getItem(`${KEY}-in`) ? { name: data.name || 'تجربة' } : null); },
    async tryDemo() { localStorage.setItem(`${KEY}-in`, '1'); authListener({ name: data.name || 'تجربة' }); },
    async updateName(name) { data.name = name; commit(); },
    async signOut() { localStorage.removeItem(`${KEY}-in`); authListener(null); },
    watch(cb) { listener = cb; cb(data); return () => { listener = () => {}; }; },
    saveItem(item) {
      const i = data.items.findIndex((x) => x.id === item.id);
      if (i < 0) data.items.push(item); else data.items[i] = item;
      commit();
    },
    deleteItem(id) { data.items = data.items.filter((x) => x.id !== id); commit(); },
    saveSettings(settings) { Object.assign(data, settings); commit(); },
  };
}

async function firebaseStore() {
  const [{ initializeApp }, auth, db] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const a = auth.getAuth(app);
  // الكاش الدائم بيخلي التطبيق يشتغل من غير نت ويرفع التعديلات لما النت يرجع
  const fs = db.initializeFirestore(app, {
    localCache: db.persistentLocalCache({ tabManager: db.persistentMultipleTabManager() }),
  });
  const userDoc = () => db.doc(fs, 'users', a.currentUser.uid);
  const itemDoc = (id) => db.doc(fs, 'users', a.currentUser.uid, 'items', id);
  let onError = (e) => console.error(e);
  const report = (p) => p.catch((e) => onError(e));

  return {
    onUser(cb) {
      auth.onAuthStateChanged(a, (u) => cb(u && { name: u.displayName || u.email, email: u.email }));
    },
    updateName: (name) => auth.updateProfile(a.currentUser, { displayName: name }),
    // Firebase بيطلب الباسورد الحالي قبل ما يغيره
    async changePassword(current, next) {
      const credential = auth.EmailAuthProvider.credential(a.currentUser.email, current);
      await auth.reauthenticateWithCredential(a.currentUser, credential);
      await auth.updatePassword(a.currentUser, next);
    },
    onError(cb) { onError = cb; },
    async signUp(name, email, password) {
      const { user } = await auth.createUserWithEmailAndPassword(a, email, password);
      await auth.updateProfile(user, { displayName: name });
      return { name };
    },
    signIn: (email, password) => auth.signInWithEmailAndPassword(a, email, password),
    resetPassword: (email) => auth.sendPasswordResetEmail(a, email),
    signOut: () => auth.signOut(a),
    watch(cb) {
      const data = { items: [], income: 0 };
      const fail = (e) => onError(e);
      const stopItems = db.onSnapshot(db.collection(userDoc(), 'items'), (snap) => {
        data.items = snap.docs.map((d) => d.data());
        cb(data);
      }, fail);
      const stopUser = db.onSnapshot(userDoc(), (snap) => {
        Object.assign(data, snap.data());
        cb(data);
      }, fail);
      return () => { stopItems(); stopUser(); };
    },
    // من غير await: وإنت أوفلاين الكتابة بتتحفظ محليًا والوعد مش بيخلص
    saveItem(item) { report(db.setDoc(itemDoc(item.id), item)); },
    deleteItem(id) { report(db.deleteDoc(itemDoc(id))); },
    saveSettings(settings) { report(db.setDoc(userDoc(), settings, { merge: true })); },
  };
}
