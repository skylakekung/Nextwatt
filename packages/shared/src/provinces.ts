/**
 * Thai provinces and the distribution utility that serves them.
 * MEA (การไฟฟ้านครหลวง) serves Bangkok, Nonthaburi and Samut Prakan;
 * PEA (การไฟฟ้าส่วนภูมิภาค) serves every other province.
 */
import type { Provider } from './tariffs.ts';

export interface Province {
  code: string;
  nameTh: string;
  nameEn: string;
}

export const PROVINCES: Province[] = [
  ['BKK', 'กรุงเทพมหานคร', 'Bangkok'],
  ['NBI', 'นนทบุรี', 'Nonthaburi'],
  ['SPK', 'สมุทรปราการ', 'Samut Prakan'],
  ['PTE', 'ปทุมธานี', 'Pathum Thani'],
  ['AYA', 'พระนครศรีอยุธยา', 'Phra Nakhon Si Ayutthaya'],
  ['ATG', 'อ่างทอง', 'Ang Thong'],
  ['LRI', 'ลพบุรี', 'Lopburi'],
  ['SBR', 'สิงห์บุรี', 'Sing Buri'],
  ['CNT', 'ชัยนาท', 'Chai Nat'],
  ['SRI', 'สระบุรี', 'Saraburi'],
  ['CBI', 'ชลบุรี', 'Chonburi'],
  ['RYG', 'ระยอง', 'Rayong'],
  ['CTI', 'จันทบุรี', 'Chanthaburi'],
  ['TRT', 'ตราด', 'Trat'],
  ['CCO', 'ฉะเชิงเทรา', 'Chachoengsao'],
  ['PRI', 'ปราจีนบุรี', 'Prachin Buri'],
  ['NYK', 'นครนายก', 'Nakhon Nayok'],
  ['SKW', 'สระแก้ว', 'Sa Kaeo'],
  ['NMA', 'นครราชสีมา', 'Nakhon Ratchasima'],
  ['BRM', 'บุรีรัมย์', 'Buriram'],
  ['SRN', 'สุรินทร์', 'Surin'],
  ['SSK', 'ศรีสะเกษ', 'Sisaket'],
  ['UBN', 'อุบลราชธานี', 'Ubon Ratchathani'],
  ['YST', 'ยโสธร', 'Yasothon'],
  ['CPM', 'ชัยภูมิ', 'Chaiyaphum'],
  ['ACR', 'อำนาจเจริญ', 'Amnat Charoen'],
  ['BKN', 'บึงกาฬ', 'Bueng Kan'],
  ['NBP', 'หนองบัวลำภู', 'Nong Bua Lamphu'],
  ['KKN', 'ขอนแก่น', 'Khon Kaen'],
  ['UDN', 'อุดรธานี', 'Udon Thani'],
  ['LEI', 'เลย', 'Loei'],
  ['NKI', 'หนองคาย', 'Nong Khai'],
  ['MKM', 'มหาสารคาม', 'Maha Sarakham'],
  ['RET', 'ร้อยเอ็ด', 'Roi Et'],
  ['KSN', 'กาฬสินธุ์', 'Kalasin'],
  ['SNK', 'สกลนคร', 'Sakon Nakhon'],
  ['NPM', 'นครพนม', 'Nakhon Phanom'],
  ['MDH', 'มุกดาหาร', 'Mukdahan'],
  ['CMI', 'เชียงใหม่', 'Chiang Mai'],
  ['LPN', 'ลำพูน', 'Lamphun'],
  ['LPG', 'ลำปาง', 'Lampang'],
  ['UTD', 'อุตรดิตถ์', 'Uttaradit'],
  ['PRE', 'แพร่', 'Phrae'],
  ['NAN', 'น่าน', 'Nan'],
  ['PYO', 'พะเยา', 'Phayao'],
  ['CRI', 'เชียงราย', 'Chiang Rai'],
  ['MSN', 'แม่ฮ่องสอน', 'Mae Hong Son'],
  ['NSN', 'นครสวรรค์', 'Nakhon Sawan'],
  ['UTI', 'อุทัยธานี', 'Uthai Thani'],
  ['KPT', 'กำแพงเพชร', 'Kamphaeng Phet'],
  ['TAK', 'ตาก', 'Tak'],
  ['STI', 'สุโขทัย', 'Sukhothai'],
  ['PLK', 'พิษณุโลก', 'Phitsanulok'],
  ['PCT', 'พิจิตร', 'Phichit'],
  ['PNB', 'เพชรบูรณ์', 'Phetchabun'],
  ['RBR', 'ราชบุรี', 'Ratchaburi'],
  ['KRI', 'กาญจนบุรี', 'Kanchanaburi'],
  ['SPB', 'สุพรรณบุรี', 'Suphan Buri'],
  ['NPT', 'นครปฐม', 'Nakhon Pathom'],
  ['SKN', 'สมุทรสาคร', 'Samut Sakhon'],
  ['SKM', 'สมุทรสงคราม', 'Samut Songkhram'],
  ['PBI', 'เพชรบุรี', 'Phetchaburi'],
  ['PKN', 'ประจวบคีรีขันธ์', 'Prachuap Khiri Khan'],
  ['NRT', 'นครศรีธรรมราช', 'Nakhon Si Thammarat'],
  ['KBI', 'กระบี่', 'Krabi'],
  ['PNA', 'พังงา', 'Phang Nga'],
  ['PKT', 'ภูเก็ต', 'Phuket'],
  ['SNI', 'สุราษฎร์ธานี', 'Surat Thani'],
  ['RNG', 'ระนอง', 'Ranong'],
  ['CPN', 'ชุมพร', 'Chumphon'],
  ['SKA', 'สงขลา', 'Songkhla'],
  ['STN', 'สตูล', 'Satun'],
  ['TRG', 'ตรัง', 'Trang'],
  ['PLG', 'พัทลุง', 'Phatthalung'],
  ['PTN', 'ปัตตานี', 'Pattani'],
  ['YLA', 'ยะลา', 'Yala'],
  ['NWT', 'นราธิวาส', 'Narathiwat'],
].map(([code, nameTh, nameEn]) => ({ code, nameTh, nameEn }));

const MEA_PROVINCES = new Set(['BKK', 'NBI', 'SPK']);

export function providerForProvince(code: string): Provider {
  return MEA_PROVINCES.has(code) ? 'MEA' : 'PEA';
}

export function provinceByCode(code: string | null | undefined): Province | undefined {
  return PROVINCES.find((p) => p.code === code);
}

export const PROVIDER_NAME_TH: Record<Provider, string> = { MEA: 'กฟน.', PEA: 'กฟภ.' };
export const PROVIDER_FULL_TH: Record<Provider, string> = {
  MEA: 'การไฟฟ้านครหลวง (กฟน.)',
  PEA: 'การไฟฟ้าส่วนภูมิภาค (กฟภ.)',
};
