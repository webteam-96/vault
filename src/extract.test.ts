import { describe, expect, it } from 'vitest'
import { dates, detect, extract } from './extract'

const read = (text: string) => { const k = detect(text)!; return { doc: k.doc, ...extract(k.type, k.doc, text) } }

describe('reading details from a document', () => {
  it('reads an Aadhaar card, and only ever takes the last 4 digits', () => {
    const r = read(`Government of India\nAR, ae sity\nMahesh Joshi\nDOB: 14/08/1974\nMALE\n2345 6789 0123\nVID : 9123 4567 8901 2345\nAddress: S/O Vasant Joshi, 12 Laxmi Road\nPune, Maharashtra - 411030\nmera aadhaar`)
    expect(r).toEqual({ doc: 'Aadhaar card', holder: 'Mahesh Joshi', last4: '0123', born: '1974-08-14', gender: 'Male', address: 'S/O Vasant Joshi, 12 Laxmi Road, Pune, Maharashtra - 411030' })
    expect(JSON.stringify(r)).not.toContain('6789')
    expect(read('Aadhaar\nXXXX XXXX 4321\nFEMALE')).toEqual({ doc: 'Aadhaar card', last4: '4321', gender: 'Female' })
    expect(read('Aadhaar\nVID : 9123 4567 8901 2345')).toEqual({ doc: 'Aadhaar card' })
  })
  it('reads both kinds of PAN card', () => {
    const want = { doc: 'PAN card', holder: 'MAHESH JOSHI', pan: 'ABCPJ1234K', born: '1974-08-14' }
    expect(read(`INCOME TAX DEPARTMENT GOVT. OF INDIA\nPermanent Account Number Card\nABCPJ1234K\n/ Name\nMAHESH JOSHI\n/ Father's Name\nVASANT JOSHI\n/ Date of Birth\n14/08/1974`)).toEqual(want)
    expect(read(`INCOME TAX DEPARTMENT GOVT. OF INDIA\nMAHESH JOSHI\nVASANT JOSHI\nDate of Birth 14/08/1974\nPermanent Account Number\nABCPJ1234K`)).toEqual(want)
  })
  it('reads a passport from its coded lines', () => {
    expect(read(`REPUBLIC OF INDIA PASSPORT\nDate of Issue\n05/03/2021\nP<INDJOSHI<<MAHESH<VASANT<<<<<<<<<<<<<<<<<<<\nZ1234567<4IND7408142M3103048<<<<<<<<<<<<<<<2`))
      .toEqual({ doc: 'Passport', holder: 'Mahesh Vasant Joshi', passport: 'Z1234567', born: '1974-08-14', issued: '2021-03-05', due: '2031-03-04' })
  })
  it('reads a vehicle policy, and leaves out what is not there', () => {
    const r = read(`Bharat General Insurance Company Limited\nMotor Insurance Policy Schedule\nPolicy No: MV-4471/2026\nRegistration No: MH 12 AB 1234\nPeriod of Insurance: 06 Jan 2026 to 05 Jan 2027\nTotal Premium: Rs. 14,200.00\nPAN: ABCPJ1234K`)
    expect(r).toEqual({ doc: 'Vehicle insurance', company: 'Bharat General Insurance Company Limited', policy: 'MV-4471/2026', vehicle: 'MH 12 AB 1234', amount: '14200', due: '2027-01-05' })
  })
  it('reads a fixed deposit receipt', () => {
    expect(read(`Janata Sahakari Bank, Pune\nFixed Deposit Receipt\nReceipt No: FD/88120\nDeposit Amount: Rs 2,50,000\nRate of Interest: 7.25%\nMaturity Date: 12-11-2027\nNominee: Sunita Joshi`))
      .toEqual({ doc: 'Fixed deposit', bank: 'Janata Sahakari Bank, Pune', receipt: 'FD/88120', amount: '250000', rate: '7.25', due: '2027-11-12', nominee: 'Sunita Joshi' })
  })
  it('never makes something up', () => {
    expect(detect('A holiday photo')).toBeUndefined()
    expect(dates('31/02/2026 45/13/2026 9811100031 1st March 2026')).toEqual(['2026-03-01'])
    expect(extract('Identity document', 'Aadhaar card', 'blurred xx 12')).toEqual({})
  })
})

describe('words from a photo, with the mistakes a reader makes', () => {
  it('joins a number that was split by a wrong space', () => {
    expect(extract('Identity document', 'PAN card', 'INCOME TAX DEPARTMENT\nPermanent Account Number Card\nABCPR1 234K\nName\nNARENDRA RAO')).toMatchObject({ pan: 'ABCPR1234K', holder: 'NARENDRA RAO' })
    expect(extract('Identity document', 'Driving licence', 'DL No : MH12 201 10012345\nIssue Date : 02-05-2011 a')).toMatchObject({ dl: 'MH12 20110012345' })
  })
  it('corrects O for 0 and I for 1 in a PAN, by place', () => expect(extract('Identity document', 'PAN card', 'A8CPR I234K').pan).toBe('ABCPR1234K'))
  it('does not take ordinary words for a PAN', () => expect(extract('Identity document', 'PAN card', 'PERMANENT ACCOUNT NUMBER CARD\nSIGNATURE').pan).toBeUndefined())
  it('knows an Aadhaar card by its number when the heading is unreadable', () => expect(detect('Shae of India\nNarendra Rao\nDOB 14/08/1974\n4821 0937 2345\nVID - 9130 4421 8830 1207')?.doc).toBe('Aadhaar card'))
  it('reads the gender from its letter, and drops scraps after a name', () => {
    expect(extract('Identity document', 'Aadhaar card', 'Narendra Rao EE\nDOB: 14/08/1974\n/ MALE\n4821 0937 2345')).toMatchObject({ holder: 'Narendra Rao', gender: 'Male' })
  })
  it('reads a date with a split year and no label', () => expect(extract('Identity document', 'Aadhaar card', 'Narendra Rao\nSTH TRIO: 14/08/1 974\n4821 0937 2345')).toMatchObject({ holder: 'Narendra Rao', born: '1974-08-14' }))
  it('drops scraps at the end of an address line', () => expect(extract('Identity document', 'Aadhaar card', 'Address:\nFlat 12, Ganesh Nagar, re\nKothrud, Pune, - £\nMaharashtra - 411038 a').address).toBe('Flat 12, Ganesh Nagar, Kothrud, Pune, Maharashtra - 411038'))
})
