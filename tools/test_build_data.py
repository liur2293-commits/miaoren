import os, sys, unittest

sys.path.insert(0, os.path.dirname(__file__))
import build_data as bd

CSV = os.path.join(os.path.dirname(__file__), '..', '..', '統測高頻40課單字.csv')


class ParseTests(unittest.TestCase):
    def test_parse_multi_pos(self):
        s = bd.parse_senses('(v.) 經營；處理；分配 (n.) 交易；數量')
        self.assertEqual(s, [{'pos': 'v.', 'zh': ['經營', '處理', '分配']}, {'pos': 'n.', 'zh': ['交易', '數量']}])

    def test_parse_combined_tag(self):
        self.assertEqual(bd.parse_senses('(v. n.) 妥協；讓步'), [{'pos': 'v. n.', 'zh': ['妥協', '讓步']}])

    def test_parse_missing_space_and_parens(self):
        self.assertEqual(bd.parse_senses('(n.)物體；目標；受詞'), [{'pos': 'n.', 'zh': ['物體', '目標', '受詞']}])
        self.assertEqual(bd.parse_senses('adj. 可看見的'), [{'pos': 'adj.', 'zh': ['可看見的']}])


class BuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cards = bd.build(bd.read_rows(CSV))
        cls.by = {c['w']: c for c in cls.cards}

    def test_counts(self):
        self.assertEqual(len(self.cards), 1693)
        self.assertEqual(sum(len(c['src']) for c in self.cards), 1725)
        self.assertEqual([c['id'] for c in self.cards], list(range(1693)))

    def test_duplicates_merged(self):
        p = self.by['present']
        self.assertEqual([s['pos'] for s in p['senses']], ['v.', 'adj.', 'n.'])
        self.assertEqual(p['unit'], 5)

    def test_errata(self):
        self.assertEqual(self.by['united']['senses'][0]['pos'], 'adj.')
        self.assertEqual(self.by['unique']['senses'][0]['pos'], 'adj.')
        self.assertEqual(self.by['mildly']['senses'][0]['pos'], 'adv.')
        self.assertEqual(self.by['professional']['senses'], [{'pos': 'n.', 'zh': ['專業人士']}])
        self.assertEqual(self.by['visible']['senses'], [{'pos': 'adj.', 'zh': ['可看見的']}])
        self.assertTrue(all(c.get('fix') for c in [self.by[w] for w in ('united', 'unique', 'mildly', 'professional', 'visible', 'object')]))

    def test_confusables(self):
        ids = {c['id']: c for c in self.cards}
        n = 0
        for c in self.cards:
            for o in c['conf']:
                n += 1
                other = ids[o]
                self.assertIn(c['id'], other['conf'])
                self.assertLessEqual(bd.lev(c['w'], other['w']), 2)
                self.assertGreaterEqual(min(len(c['w']), len(other['w'])), 5)
                self.assertGreaterEqual(1 - bd.lev(c['w'], other['w']) / max(len(c['w']), len(other['w'])), 0.75)
            for o in c['fam']:
                self.assertIn(o, c['conf'])
                self.assertIn(c['id'], ids[o]['fam'])
        self.assertGreater(n, 0)
        self.assertIn(self.by['advise']['id'], self.by['advice']['conf'])
        self.assertIn(self.by['effect']['id'], self.by['affect']['conf'])
        self.assertIn(self.by['accurate']['id'], self.by['accuracy']['fam'])
        self.assertIn(self.by['advise']['id'], self.by['advice']['fam'])
        self.assertNotIn(self.by['effect']['id'], self.by['affect']['fam'])

    def test_shorter_meanings(self):
        self.assertEqual(bd.merge_same([{'pos': 'v.', 'zh': ['治療']}, {'pos': 'n.', 'zh': ['治療']}, {'pos': 'n.', 'zh': ['藥']}]),
                         [{'pos': 'v. n.', 'zh': ['治療']}, {'pos': 'n.', 'zh': ['藥']}])
        cards = [{'w': 'rude', 'senses': [{'pos': 'adj.', 'zh': ['粗魯的', '粗暴的']}]},
                 {'w': 'cure', 'senses': [{'pos': 'v.', 'zh': ['治療']}, {'pos': 'n.', 'zh': ['治療']}]}]
        bd.simplify(cards, {'rude': bd.parse_senses('(adj.) 粗魯的')})
        self.assertEqual(cards[0]['senses'], [{'pos': 'adj.', 'zh': ['粗魯的']}])
        self.assertEqual(cards[0]['zhAll'], ['粗魯的', '粗暴的'])     # the merged-away meaning still blocks wrong choices
        self.assertEqual(cards[1]['senses'], [{'pos': 'v. n.', 'zh': ['治療']}])
        self.assertNotIn('zhAll', cards[1])
        with self.assertRaises(ValueError):
            bd.simplify(cards, {'rudee': bd.parse_senses('(adj.) 粗魯的')})

    def test_simplify_file(self):
        table = bd.read_simplify()
        self.assertGreater(len(table), 500)
        cards = bd.simplify(bd.build(bd.read_rows(CSV)), table)
        by = {c['w']: c for c in cards}
        for c in cards:
            shown = [z for s in c['senses'] for z in s['zh']]
            self.assertTrue(shown)
            self.assertTrue(set(shown) <= set(c.get('zhAll', shown)))
            full = {z for s in self.by[c['w']]['senses'] for z in s['zh']}
            self.assertTrue(full <= set(c.get('zhAll', shown)), c['w'])    # nothing of the source is lost for the checks
        self.assertEqual(len({z for s in by['company']['senses'] for z in s['zh']} & {'陪伴', '公司'}), 2)
        self.assertEqual(len({z for s in by['rough']['senses'] for z in s['zh']} & {'粗糙的', '粗暴的'}), 2)

    def test_family(self):
        self.assertTrue(bd.same_family('decide', 'decision'))
        self.assertTrue(bd.same_family('accuracy', 'accurate'))
        self.assertTrue(bd.same_family('advice', 'advise'))
        self.assertFalse(bd.same_family('affect', 'effect'))
        self.assertFalse(bd.same_family('agent', 'alert'))


if __name__ == '__main__':
    unittest.main()
