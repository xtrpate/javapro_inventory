import { SearchPicker } from './SearchPicker.jsx';
import { tx } from './transactionLabels.js';

// 2026 JAVAPRO Machinery Works company profile, “List of Major Customers,” printed pages 07–10.
const customers = [
  'Halal Dressed Chicken Processing Plant (iDevelop)', 'Mar-Lyn’s Dressed Chicken Dressing Plant',
  'MGM Livestock', 'Agro Foods Processing Inc.', 'La Primera Pollo Inc.', 'RAV Dressing Plant',
  'RG Dressed Chicken and Processing Plant', 'Bataan Dressing Plant', 'Aiza Poultry Trading',
  'Cebu Shirilin Corporation', 'Rospin', 'Daxenos Live and Dressed Chicken',
  'Martinez Chicken Dressing Services', 'Bryan BJ Poultry Dressing Plant', 'Farmrich Corporation',
  'IVC Dressing Plant', 'Leyte Agri Ventures Corporation', 'Profresh Dressing Plant', 'Prime Vibe Corporation',
  'Mersant Poultry Purchasing Corporation', 'D & G Farm', 'RGRS', 'RTMG Ogis Lechon Manok',
  'RJA Poultry Dressing Plant', 'RM Prime Processing Plant', 'JSC Mommy’s Best', 'Mister Manok Dressing Plant',
  'Marilao Bulacan Poultry Processing Inc. (MBPPI)', 'ARQ Farm Dressing Plant', 'Marfran Poultry Processing Inc.',
  'Kelz Chicken Depot', 'Pearl Poultry Dressing Plant', 'Abba Bless Agri Farm Corporation', 'JNJ Dressing Plant',
  'John & Jeff Dressing Plant', '3J Foods Corporation', 'Agri Pacific', 'Andok’s Litson Corporation',
  'Barbatos Ventures Corporation', 'Bounty Fresh Foods', 'C-Joy Dressing Plant', 'Corden Agri Industries',
  'Doxo Ingredients', 'EACA Agro Ventures', 'Foster Food Dressing Plant', 'Gama Foods Corporation',
  'Happiness Farm', 'Nelias Dress Chicken', 'Ormoc CJL Farm Institute', 'PBE & Sons', 'Poultry Omnis Inc.',
  'Silangan Poultry Dressing Plant', 'Sotero Farm', 'Vitarich Corporation', 'Qorban Enterprises',
  'Quezon Poultry and Livestock Corporation (QPLC)', 'Mabitac Slaughterhouse', 'Science City of Muñoz',
  'Binalbagan Slaughterhouse', 'Municipality of Agriculture', 'Municipality of Basey',
  'Municipality of Moises Padilla', 'Municipality of Toboso', 'Municipality of Pila', 'Municipality of Murcia',
  'Municipality of San Carlos', 'Municipality of Binalonan', 'Municipality of Dumangas',
  'Provincial Government of Aklan', 'Municipality of Nueva Ecija', 'EACA Slaughterhouse',
  'Municipality of Albuera', 'Municipality of Balayan', 'Poblacion Leyte-Leyte', 'Tubigan Builders',
  'Hardline Builders and Sales', 'Municipality of Maasin City', 'Municipality of Guiuan',
  'Municipality of Hinunangan', 'Municipality of Liloan', 'Pro Fresh Poultry Dressing Co. – Slaughterhouse',
  'TAM Construction & Supplies', 'Ross Engineering & Construction', 'A.I Builders and Enterprises',
  'Municipality of Balanga, Bataan', 'Agro Filipino Inc.', 'Gropower Agro Industrial Corporation',
  'Danway Processing Corporation', 'Proteios Innovations', 'ADG', 'Unideco Agri Cultural Corp.', 'Texicon',
  'PSP Aqua', 'Malawak Bostos Agri Processing (MBAP)', 'Femia Azores', 'Philbest Production Internal Corporation',
  'Royale Cold Storage', 'Aftermath Resources Inc.',
].sort((a, b) => a.localeCompare(b)).map(name => ({
  id: name, name, search: name === 'ARQ Farm Dressing Plant' ? 'RAQ Farm Dressing Plant' : '',
}));

export function CustomerReference({ value, onChange }) {
  return <SearchPicker label={tx.external + ' (optional)'} placeholder="Search customers or enter a reference"
    items={customers} value={value} onChange={onChange} freeText />;
}
