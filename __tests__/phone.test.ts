import {
  PHONE_COUNTRIES,
  formatPhoneDisplay,
  normalizePhone,
  phoneTelUrl,
  splitPhone,
} from '@/lib/phone';

describe('phone contract', () => {
  // Every test vector in the shared phone spec (backend, website, both apps).
  const vectors: [string, string | undefined, string | null][] = [
    ['0512345678', '966', '+966512345678'],
    ['512345678', '966', '+966512345678'],
    ['966512345678', '966', '+966512345678'],
    ['+966 51 234 5678', '880', '+966512345678'],
    ['00966512345678', undefined, '+966512345678'],
    ['01712345678', '880', '+8801712345678'],
    ['1712345678', '880', '+8801712345678'],
    ['01712345678', undefined, '+8801712345678'],
    ['0512345678', undefined, '+966512345678'],
    ['8801712345678', undefined, '+8801712345678'],
    ['+971 50 123 4567', undefined, '+971501234567'],
    ['0501234567', '971', '+971501234567'],
    ['12345', '966', null],
    ['05123456789', '966', null],
    ['+44 7400 123456', undefined, '+447400123456'],
    ['+86 138 0013 8000', undefined, '+8613800138000'],
    ['abc', undefined, null],
    ['', undefined, null],
  ];

  it.each(vectors)('normalizePhone(%p, %p) → %p', (input, dial, expected) => {
    expect(normalizePhone(input, dial)).toBe(expected);
  });

  it('accepts the picker dial as +966, 966 or 00966', () => {
    expect(normalizePhone('0512345678', '+966')).toBe('+966512345678');
    expect(normalizePhone('0512345678', '00966')).toBe('+966512345678');
  });

  it('splits stored values for the picker, legacy local forms included', () => {
    expect(splitPhone('+8801712345678')).toEqual({ iso: 'BD', dial: '880', national: '1712345678' });
    expect(splitPhone('0512345678')).toEqual({ iso: 'SA', dial: '966', national: '512345678' });
    expect(splitPhone('01712345678')).toEqual({ iso: 'BD', dial: '880', national: '1712345678' });
    expect(splitPhone('')).toEqual({ iso: 'SA', dial: '966', national: '' });
    expect(splitPhone(null)).toEqual({ iso: 'SA', dial: '966', national: '' });
    // Unparseable or outside the table: Saudi Arabia with the raw digits to fix.
    expect(splitPhone('12-34')).toEqual({ iso: 'SA', dial: '966', national: '1234' });
    expect(splitPhone('+8613800138000')).toEqual({ iso: 'SA', dial: '966', national: '8613800138000' });
  });

  it('formats for display as "+dial NSN", raw when unparseable', () => {
    expect(formatPhoneDisplay('+966512345678')).toBe('+966 512345678');
    expect(formatPhoneDisplay('0512345678')).toBe('+966 512345678');
    expect(formatPhoneDisplay('+8801712345678')).toBe('+880 1712345678');
    expect(formatPhoneDisplay('abc')).toBe('abc');
    expect(formatPhoneDisplay(null)).toBe('');
  });

  it('builds tel: links in E.164', () => {
    expect(phoneTelUrl('0512345678')).toBe('tel:+966512345678');
    expect(phoneTelUrl('+966 51 234 5678')).toBe('tel:+966512345678');
    expect(phoneTelUrl(null)).toBeNull();
  });

  it('keeps the shared country table order, Saudi Arabia first', () => {
    expect(PHONE_COUNTRIES.map((c) => c.iso)).toEqual([
      'SA', 'BD', 'AE', 'KW', 'QA', 'BH', 'OM', 'JO', 'EG', 'YE', 'SD', 'PK', 'IN', 'NP', 'LK', 'PH', 'ID', 'GB', 'US',
    ]);
    // Every example is a valid number for its own country.
    for (const c of PHONE_COUNTRIES) {
      expect(normalizePhone(c.example, c.dial)).toBe(`+${c.dial}${c.example}`);
    }
  });
});
