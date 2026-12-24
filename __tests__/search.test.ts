import { searchList } from '@/lib/search'

const list = [
  { name: 'Roasted Veggies', more: ['Vegetable'] },
  { name: 'Egg Fry', more: ['Egg', 'Two fried eggs'] },
  { name: 'Chicken & Egg Rice', more: ['Rice'] },
  { name: 'Hilsa Curry', more: ['Fish & Seafood', null] },
  { name: 'كبسة الدجاج', more: ['أرز'] },
  { name: 'ইলিশ ভাজা', more: [] },
]
const find = (term: string) => searchList(list, term, (x) => x).map((x) => x.name)

describe('searchList', () => {
  it('returns the list untouched without a term', () => {
    expect(searchList(list, '  ', (x) => x)).toBe(list)
  })
  it('puts names that start with the word first', () => {
    expect(find('EGG')).toEqual(['Egg Fry', 'Chicken & Egg Rice', 'Roasted Veggies'])
  })
  it('needs every word, in any order', () => {
    expect(find('rice chick')).toEqual(['Chicken & Egg Rice'])
    expect(find('rice fish')).toEqual([])
  })
  it('finds by category', () => {
    expect(find('seafood')).toEqual(['Hilsa Curry'])
  })
  it('understands Arabic spelling variants and Bangla', () => {
    expect(find('كبسه دجاج')).toEqual(['كبسة الدجاج'])
    expect(find('ارز')).toEqual(['كبسة الدجاج'])
    expect(find('ইলিশ')).toEqual(['ইলিশ ভাজা'])
  })
})
