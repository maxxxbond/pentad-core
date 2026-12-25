import json
from pathlib import Path
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'python'))
from pentad_core import WIRE_VERSION, file_job, request, line, cancel


class WireTests(unittest.TestCase):
    def test_real_wire_fixture_is_shared(self):
        frames = json.loads((HERE/'fixtures/session.json').read_text())
        self.assertEqual(WIRE_VERSION, frames[0]['protocol'])
        job = file_job('checksum',options={'algorithm':'sha256'},text='Pentad')
        self.assertEqual(job, json.loads((HERE/'fixtures/file-job.json').read_text()))
        self.assertEqual(json.loads(line(request(1,'file.run',job))),frames[1])
        self.assertEqual(json.loads(line(cancel(1))),frames[3])
    def test_no_mutating_arguments(self):
        opt = {'mode':'old'}
        inputs = ['file:///one']
        payload = file_job('abc',inputs,opt); opt['mode']='new'; inputs.clear()
        self.assertEqual(payload,{'operation':'abc','inputs':['file:///one'],'options':{'mode':'old'}})
    def test_identifiers(self):
        for i in [True,-1,0,1.5,2**53]:
            with self.subTest(i=i), self.assertRaises(ValueError): request(i,'x',{})
            with self.subTest(i=i), self.assertRaises(ValueError): cancel(i)
    def test_truncated_or_non_json_cannot_be_written(self):
        for value in [{'x':'ї'*524288}, {'x':float('nan')}]:
            with self.assertRaises(ValueError): line(value)
    def test_shape(self):
        for args in [('x','/one',None),('',(),{}),('x',[1],None),('x',(),[])]:
            with self.assertRaises(ValueError): file_job(*args)
        for t in (True,0,3600001):
            with self.assertRaises(ValueError): request(1,'x',{},t)
