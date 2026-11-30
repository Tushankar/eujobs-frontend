import mongoose from 'mongoose'
await mongoose.connect(process.env.MONGODB_URI)
const db = mongoose.connection.db
for (const lang of ['pt','de']) {
  const r = await db.collection('homepagetranslations').findOne({ language: lang })
  const keys = Object.keys(r?.fields ?? {})
  console.log(lang, keys.length, keys.slice(0, 20).join(', '))
}
const names = (await db.listCollections().toArray()).map(c => c.name).filter(n => /ai|usage/i.test(n))
console.log('collections:', names.join(', '))
for (const n of names) {
  const rows = await db.collection(n).find({ $or: [{ kind: 'homepage_translation' }, { feature: 'homepage_translation' }] }).sort({ _id: -1 }).limit(12).toArray()
  for (const x of rows) { const { _id, ...rest } = x; console.log(n, JSON.stringify(rest).slice(0, 260)) }
}
await mongoose.disconnect()
