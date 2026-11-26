"""Regression: password-only login, role boundaries and logout."""
import argparse
import json
import urllib.error
import urllib.request

p = argparse.ArgumentParser()
p.add_argument('--api', default='http://localhost:8787')
p.add_argument('--login', required=True)
p.add_argument('--password', required=True)
p.add_argument('--role', choices=['ADMIN', 'TEACHER'], required=True)
a = p.parse_args()
cookie = ''


def request(path, body=None):
    global cookie
    headers = {'Content-Type': 'application/json', 'x-requested-with': 'taiyue', 'Cookie': cookie}
    req = urllib.request.Request(a.api + '/api/v1' + path, data=None if body is None else json.dumps(body).encode(), headers=headers)
    try:
        response = urllib.request.urlopen(req)
    except urllib.error.HTTPError as error:
        response = error
    if response.headers.get('Set-Cookie'):
        cookie = response.headers['Set-Cookie'].split(';')[0]
    return response.status, json.loads(response.read())


assert request('/auth/login', {'login': a.login, 'password': a.password + '-wrong'})[0] == 401
status, result = request('/auth/login', {'login': a.login, 'password': a.password})
assert status == 200 and result['role'] == a.role and result['mfa'] is None
try:
    status, result = request('/auth/me')
    assert status == 200 and result['user']['mfa'] is None
    assert request('/admin/today')[0] == (200 if a.role == 'ADMIN' else 403)
finally:
    assert request('/auth/logout', {})[0] == 200
assert request('/admin/today')[0] == 401
print(a.role + ': password login, role boundary and logout passed')
