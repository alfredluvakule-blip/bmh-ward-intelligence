-- Reference departments and wards for Benjamin Mkapa Hospital, based on the sample ward
-- management reports ("Taarifa ya usimamizi wa wodi"). Thresholds and bed capacities are
-- starting values: confirm and adjust them in Settings.

insert into public.departments (code, name, category, long_stay_threshold_days, expected_reports_per_day, aliases) values
  ('EMD',   'Emergency Medicine Department', 'emergency',     2,  1, '{EMD,Emergency,"Emergency Department","Idara ya Magonjwa ya Dharura",Dharura}'),
  ('ICU',   'Intensive Care Unit',            'critical_care', 14, 1, '{ICU,"Intensive Care"}'),
  ('CCU',   'Coronary Care Unit',             'critical_care', 7,  1, '{CCU,"Coronary Care"}'),
  ('NCU',   'Neonatal Care Unit',             'paediatric',    14, 1, '{NCU,"Neonatal Unit","Neonatal Care","Neonatal Care Unit"}'),
  ('THR',   'Theatre',                        'theatre',       null, 1, '{Theatre,OT,"Operating Theatre",Theater,"Chumba cha Upasuaji"}'),
  ('SURG',  'Surgical Wards',                 'surgical',      7,  1, '{Surgical,"Surgical Ward","Surgical Wodi","Wodi ya Upasuaji",Urology,"Orthopaedic & Neuro","Ortho & Neuro"}'),
  ('MED',   'Medical Wards',                  'medical',       7,  1, '{Medical,"Medical Ward","Magonjwa ya Ndani","Internal Medicine",FMW,MMW}'),
  ('HEM',   'Haematology & BMT',              'medical',       14, 1, '{Hematology,Haematology,"Magonjwa ya Damu",BMT,"Upandikizaji Uloto"}'),
  ('VIP',   'VIP Wards',                      'private',       7,  1, '{VIP,"VIP 1","VIP 01","VIP 2","VIP 02"}'),
  ('PRIV',  'Private Ward',                   'private',       7,  1, '{Private,"Private Ward"}'),
  ('OBS',   'Obstetrics and Gynaecology',     'obstetrics',    7,  1, '{OBS,OBGYN,"Wodi ya Kina Mama Wajawazito","Labour Ward",Maternity,Postnatal,Antenatal}'),
  ('PAED',  'Paediatric Ward',                'paediatric',    7,  1, '{Paediatric,Paeds,Pediatric,"Wodi ya Watoto"}'),
  ('ENG',   'Engineering and Maintenance',    'support_service', null, 0, '{Engineering,Engineer,Injinia,Maintenance,Ufundi,"Idara ya Ufundi",Mafundi}'),
  ('BME',   'Biomedical Engineering',         'support_service', null, 0, '{Biomedical,"Biomedical Engineering",BME}'),
  ('ICT',   'ICT',                            'support_service', null, 0, '{ICT,IT,TEHAMA,Tehama,HIS,Mfumo,"Hospital Information System"}'),
  ('PMU',   'Procurement (PMU)',              'administration',  null, 0, '{PMU,Manunuzi,"Ofisi ya Manunuzi",Procurement,Mzabuni}'),
  ('SW',    'Social Welfare',                 'support_service', null, 0, '{"Social Welfare","Ustawi wa Jamii",Social}'),
  ('LAB',   'Laboratory',                     'clinical_support', null, 0, '{Lab,Laboratory,Maabara}'),
  ('RAD',   'Radiology',                      'clinical_support', null, 0, '{Radiology,X-ray,Imaging,CT,MRI,ECHO}'),
  ('PHARM', 'Pharmacy',                       'clinical_support', null, 0, '{Pharmacy,Famasia,Dawa}'),
  ('NURS',  'Nursing Services Directorate',   'administration',  null, 0, '{DNS,"Nursing Services","Director of Nursing",Supervisor}')
on conflict (code) do nothing;

insert into public.wards (department_id, code, name, bed_capacity, aliases)
select d.id, w.code, w.name, w.beds, w.aliases
from (values
  ('EMD',  'EMD',      'EMD',                         null::int, '{EMD}'::text[]),
  ('ICU',  'ICU',      'ICU',                         null, '{ICU}'),
  ('CCU',  'CCU',      'CCU',                         null, '{CCU,"Coronary Care Unit"}'),
  ('NCU',  'NCU',      'Neonatal Care Unit',          null, '{NCU,"Neonatal Unit"}'),
  ('THR',  'THR-MAIN', 'Main Theatre',                null, '{Theatre,OT}'),
  ('SURG', 'SURG',     'Surgical Ward',               null, '{"Surgical Ward","Surgical Wodi"}'),
  ('SURG', 'URO',      'Urology Ward',                null, '{Urology,"Wodi Urology"}'),
  ('SURG', 'ORTHO',    'Orthopaedic & Neuro Ward',    null, '{"Orthopaedic & Neuro","Ortho & Neuro",Orthopaedic,Neuro}'),
  ('MED',  'FMW',      'Female Medical Ward',         null, '{FMW,"Wodi ya Wanawake Magonjwa ya Ndani"}'),
  ('MED',  'MMW',      'Male Medical Ward',           null, '{MMW,"Male Medical Ward","Wodi ya Wanaume Magonjwa ya Ndani",Nephrology,Cardiology,HDU,"Internal I","Internal II",IF}'),
  ('HEM',  'BMT',      'Haematology / BMT Unit',      null, '{BMT,"Kitengo cha Upandikizaji Uloto",Hematology}'),
  ('VIP',  'VIP1',     'VIP 1',                       null, '{"VIP 1","VIP 01","VIP1"}'),
  ('VIP',  'VIP2',     'VIP 2',                       null, '{"VIP 2","VIP 02","VIP2"}'),
  ('PRIV', 'PRIV',     'Private Ward',                null, '{Private,"Private Ward"}'),
  ('OBS',  'OBS',      'Obstetrics Ward',             null, '{OBS,"Wodi ya Kina Mama Wajawazito"}'),
  ('PAED', 'PAED',     'Paediatric Ward',             null, '{"Wodi ya Watoto",Paediatric,Paeds}')
) as w(dept_code, code, name, beds, aliases)
join public.departments d on d.code = w.dept_code
on conflict (code) do nothing;
